// Package pyramid builds the time pyramid. A tile is written only where its detail differs from what
// its parent would interpolate, so the file count follows the information in the data, not the span.
package pyramid

import (
	"math"
	"runtime"
	"sync"

	"lifeweave/weavepack/internal/interim"
	"lifeweave/weavepack/internal/lwt"
)

type Key struct {
	Level, Index int
}

type Tile struct {
	Key   Key
	Bytes []byte
}

func start(s interim.Span, k Key) int { return s.Origin() + k.Index*s.Step(k.Level)*s.SamplesPerTile }

// at samples a region-major annual array; outside the data span it is absent.
func at(d *interim.Data, v []float32, row, year int) float64 {
	i := year - d.Meta.FirstYear
	if i < 0 || i >= d.Meta.Years {
		return math.NaN()
	}
	return float64(v[row*d.Meta.Years+i])
}

func qualityAt(d *interim.Data, q []uint8, row, year int) uint8 {
	i := year - d.Meta.FirstYear
	if i < 0 || i >= d.Meta.Years {
		return interim.Missing
	}
	return q[row*d.Meta.Years+i]
}

func logRange(m interim.MetricConfig) [2]float64 {
	if m.Scale == "log" {
		return [2]float64{math.Log(m.LogFloor), math.Log(m.Range[1])}
	}
	return m.Range
}

// columns writes every column for the given sample years.
func columns(d *interim.Data, w *lwt.Writer, years []int, cohorts bool) {
	n, R := len(years), d.R()
	pop := make([]float32, R*n)
	for r := 0; r < R; r++ {
		for j, y := range years {
			if v := at(d, d.Population.Values, r, y); !math.IsNaN(v) {
				pop[r*n+j] = float32(v)
			}
		}
	}
	w.F32("population", pop)
	for _, m := range d.Metrics {
		q := make([]uint8, R*n)
		norm := make([]float64, R*n)
		for r := 0; r < R; r++ {
			for j, y := range years {
				q[r*n+j] = qualityAt(d, m.Quality, r, y)
				norm[r*n+j] = m.Config.Norm(at(d, m.Values, r, y))
			}
		}
		w.U8("quality:"+m.Config.ID, q)
		if m != d.Population {
			w.U16("metric:"+m.Config.ID, norm, 1, n, logRange(m.Config), m.Config.Scale)
		}
	}
	if !cohorts {
		return
	}
	S := d.Meta.Slots
	share, female := make([]float64, R*S*n), make([]float64, R*S*n)
	anyFemale := false
	cq := make([]uint8, R*n)
	for r := 0; r < R; r++ {
		for j, y := range years {
			cq[r*n+j] = qualityAt(d, d.CohortQuality, r, y)
			for s := 0; s < S; s++ {
				v := at(d, d.CohortShare, r*S+s, y)
				if math.IsNaN(v) {
					v = 0
				}
				share[(r*S+s)*n+j] = v
				f := at(d, d.CohortFemale, r*S+s, y)
				female[(r*S+s)*n+j] = f
				anyFemale = anyFemale || !math.IsNaN(f)
			}
		}
	}
	w.U8("quality:cohort", cq)
	w.U16("cohort:share", share, S, n, [2]float64{0, 1}, "")
	if anyFemale {
		w.U16("cohort:female", female, S, n, [2]float64{0, 1}, "")
	}
}

func build(d *interim.Data, k Key) (Tile, error) {
	s := d.Span
	years := make([]int, s.SamplesPerTile+1)
	for i := range years {
		years[i] = start(s, k) + i*s.Step(k.Level)
	}
	w := &lwt.Writer{Header: lwt.Header{Kind: "tile", Level: k.Level, Index: k.Index, Group: s.RegionGroups[0],
		Start: years[0], Step: s.Step(k.Level), Samples: len(years), Regions: d.R()}}
	columns(d, w, years, k.Level >= s.CohortMinLevel)
	b, err := w.Bytes()
	return Tile{k, b}, err
}

// adds reports whether samples at this level carry detail the parent level cannot interpolate.
func adds(d *interim.Data, k Key) bool {
	s := d.Span
	step := s.Step(k.Level)
	if k.Level == s.CohortMinLevel {
		return true
	}
	t0 := start(s, k)
	for i := 1; i < s.SamplesPerTile; i += 2 { // odd samples are the ones the parent lacks
		y := t0 + i*step
		if y-step < s.FirstYear || y+step > s.LastYear {
			if y >= s.FirstYear && y <= s.LastYear {
				return true
			}
			continue
		}
		for r := 0; r < d.R(); r++ {
			for _, m := range d.Metrics {
				a, b, v := at(d, m.Values, r, y-step), at(d, m.Values, r, y+step), at(d, m.Values, r, y)
				if math.IsNaN(a) != math.IsNaN(v) || math.IsNaN(b) != math.IsNaN(v) {
					return true
				}
				c := m.Config
				if !math.IsNaN(v) && v > c.LogFloor && math.Abs(c.Norm(v)-(c.Norm(a)+c.Norm(b))/2) > c.Tolerance {
					return true
				}
			}
			if k.Level > s.CohortMinLevel {
				for sl := 0; sl < d.Meta.Slots; sl++ {
					row := r*d.Meta.Slots + sl
					a, b, v := at(d, d.CohortShare, row, y-step), at(d, d.CohortShare, row, y+step), at(d, d.CohortShare, row, y)
					if math.Abs(v-(a+b)/2) > d.Meta.Tolerance["tileCohortShare"] {
						return true
					}
				}
			}
		}
	}
	return false
}

// Build returns every tile worth writing, always including the ancestors of each.
func Build(d *interim.Data) ([]Tile, error) {
	s := d.Span
	need := map[Key]bool{{0, 0}: true}
	for l := s.MaxLevel(); l >= 1; l-- {
		width := s.Step(l) * s.SamplesPerTile
		first, last := (s.FirstYear-s.Origin())/width, (s.LastYear-s.Origin())/width
		for i := first; i <= last; i++ {
			k := Key{l, i}
			if need[k] || adds(d, k) {
				for ; k.Level >= 0; k = (Key{k.Level - 1, k.Index / 2}) {
					need[k] = true
				}
			}
		}
	}
	keys := make([]Key, 0, len(need))
	for l := 0; l <= s.MaxLevel(); l++ {
		for i := 0; i < 1<<l; i++ {
			if need[Key{l, i}] {
				keys = append(keys, Key{l, i})
			}
		}
	}
	out := make([]Tile, len(keys))
	errs := make([]error, len(keys))
	var wg sync.WaitGroup
	sem := make(chan struct{}, runtime.NumCPU())
	for i, k := range keys {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			out[i], errs[i] = build(d, k)
			<-sem
		}()
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

// Overview is one small file of uneven keyframes: enough to lay out and draw the whole cable at once.
func Overview(d *interim.Data) ([]byte, error) {
	var years []int
	add := func(from, to, step int) {
		for y := from; y < to; y += step {
			years = append(years, y)
		}
	}
	add(d.Span.FirstYear, 1, 250)
	add(1, 1700, 50)
	add(1700, 1900, 5)
	add(1900, d.Span.LastYear, 1)
	years = append(years, d.Span.LastYear)
	w := &lwt.Writer{Header: lwt.Header{Kind: "overview", Group: d.Span.RegionGroups[0], Start: years[0],
		Samples: len(years), Regions: d.R(), Years: years}}
	columns(d, w, years, false)
	return w.Bytes()
}
