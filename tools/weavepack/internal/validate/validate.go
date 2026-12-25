// Package validate holds the checks that must pass before a pack is written, and the round-trip after.
package validate

import (
	"fmt"
	"math"
	"math/rand/v2"
	"strconv"

	"lifeweave/weavepack/internal/interim"
	"lifeweave/weavepack/internal/lwt"
)

type Report struct {
	Checks []Check `json:"checks"`
}

type Check struct {
	Name   string `json:"name"`
	OK     bool   `json:"ok"`
	Detail string `json:"detail"`
}

func (r *Report) add(name string, ok bool, format string, a ...any) {
	r.Checks = append(r.Checks, Check{name, ok, fmt.Sprintf(format, a...)})
}

func (r *Report) OK() bool {
	for _, c := range r.Checks {
		if !c.OK {
			return false
		}
	}
	return true
}

// Source checks the harmonised data itself.
func Source(d *interim.Data, r *Report) {
	Y, R, S := d.Meta.Years, d.R(), d.Meta.Slots
	worst := 0.0
	for i := 0; i < R; i++ {
		for y := 0; y < Y; y++ {
			p := float64(d.Population.Values[i*Y+y])
			if math.IsNaN(p) || p <= 0 {
				continue
			}
			sum := 0.0
			for s := 0; s < S; s++ {
				sum += float64(d.CohortShare[(i*S+s)*Y+y])
			}
			worst = math.Max(worst, math.Abs(sum-1))
		}
	}
	r.add("Generations add up to each country's population", worst <= d.Meta.Tolerance["cohortTotal"], "largest gap %.4f%%", worst*100)

	for ys, ref := range d.Meta.WorldReference {
		y, _ := strconv.Atoi(ys)
		sum := 0.0
		for i := 0; i < R; i++ {
			if v := float64(d.Population.Values[i*Y+y-d.Meta.FirstYear]); !math.IsNaN(v) {
				sum += v
			}
		}
		gap := math.Abs(sum/ref - 1)
		r.add("World total in "+ys, gap <= d.Meta.Tolerance["worldTotal"], "%.0f against %.0f in the source (%.3f%%)", sum, ref, gap*100)
	}

	for _, m := range d.Metrics {
		bad, unflagged := 0, 0
		for i, v := range m.Values {
			nan := math.IsNaN(float64(v))
			if !nan && (float64(v) < m.Config.Range[0] || float64(v) > m.Config.Range[1]) {
				bad++
			}
			if nan != (m.Quality[i] == interim.Missing) {
				unflagged++
			}
		}
		r.add(m.Config.ID+" stays in range", bad == 0, "%d values outside %v", bad, m.Config.Range)
		r.add(m.Config.ID+" always carries a quality flag", unflagged == 0, "%d without", unflagged)
	}
	neg := 0
	for _, v := range d.CohortShare {
		if v < 0 {
			neg++
		}
	}
	r.add("No generation has negative people", neg == 0, "%d negative", neg)
}

// RoundTrip re-reads packed tiles and compares a random sample with the harmonised data.
func RoundTrip(d *interim.Data, tiles [][]byte, r *Report) error {
	rng := rand.New(rand.NewPCG(12000, 1))
	n, worst := 0, map[string]float64{}
	for _, b := range tiles {
		t, err := lwt.Read(b)
		if err != nil {
			return err
		}
		h := t.Header
		for _, m := range d.Metrics {
			id := "metric:" + m.Config.ID
			if m == d.Population {
				id = "population"
			}
			got := t.Get(id)
			for i := range got {
				if rng.Float64() > d.Meta.Validation.RoundTripFraction {
					continue
				}
				y := h.Start + i%h.Samples*h.Step - d.Meta.FirstYear
				if y < 0 || y >= d.Meta.Years {
					continue
				}
				want := float64(m.Values[i/h.Samples*d.Meta.Years+y])
				if m == d.Population && math.IsNaN(want) {
					want = 0
				}
				n++
				if math.IsNaN(want) != math.IsNaN(got[i]) {
					return fmt.Errorf("%s: missing-value mismatch in L%d/%d", id, h.Level, h.Index)
				}
				if !math.IsNaN(want) {
					e := math.Abs(m.Config.Norm(want) - m.Config.Norm(got[i]))
					worst[m.Config.ID] = math.Max(worst[m.Config.ID], e)
				}
			}
		}
	}
	for _, m := range d.Metrics {
		r.add(m.Config.ID+" survives packing", worst[m.Config.ID] < 0.001, "largest error %.5f%% of range", worst[m.Config.ID]*100)
	}
	r.add("Values compared after packing", n > 1000, "%d", n)
	return nil
}
