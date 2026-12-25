// Package interim reads the annual matrices written by the Python pipeline and the shared config.
package interim

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
)

const Missing = 255

type Span struct {
	FirstYear       int      `json:"firstYear"`
	LastYear        int      `json:"lastYear"`
	RootSpanYears   int      `json:"rootSpanYears"`
	RootEndYear     int      `json:"rootEndYear"`
	SamplesPerTile  int      `json:"samplesPerTile"`
	FinestStepYears int      `json:"finestStepYears"`
	CohortYears     int      `json:"cohortYears"`
	CohortSlots     int      `json:"cohortSlots"`
	CohortMinLevel  int      `json:"cohortMinLevel"`
	RegionDepth     string   `json:"regionDepth"`
	RegionGroups    []string `json:"regionGroups"`
}

func (s Span) Origin() int        { return s.RootEndYear - s.RootSpanYears }
func (s Span) Step(level int) int { return s.RootSpanYears >> level / s.SamplesPerTile }
func (s Span) MaxLevel() int {
	l := 0
	for s.Step(l) > s.FinestStepYears {
		l++
	}
	return l
}

type MetricConfig struct {
	ID        string     `json:"id"`
	Order     int        `json:"order"`
	Range     [2]float64 `json:"range"`
	Scale     string     `json:"scale"`
	LogFloor  float64    `json:"logFloor"`
	Tolerance float64    `json:"tolerance"`
}

// Norm maps a value to 0..1 over the metric's declared range, in log space for log metrics.
func (m MetricConfig) Norm(v float64) float64 {
	lo, hi := m.Range[0], m.Range[1]
	if m.Scale == "log" {
		lo = m.LogFloor
		return math.Log(math.Max(v, lo)/lo) / math.Log(hi/lo)
	}
	return (v - lo) / (hi - lo)
}

type Metric struct {
	Config  MetricConfig
	Raw     json.RawMessage
	Values  []float32 // region-major, one per year; NaN where no source has a value
	Quality []uint8
}

type Region struct {
	ID   string `json:"id"`
	Rope string `json:"rope"`
}

type Meta struct {
	FirstYear      int                `json:"firstYear"`
	Years          int                `json:"years"`
	Slots          int                `json:"slots"`
	Regions        []json.RawMessage  `json:"regions"`
	Metrics        []string           `json:"metrics"`
	WorldReference map[string]float64 `json:"worldReference"`
	Tolerance      map[string]float64 `json:"tolerance"`
	Validation     struct {
		RoundTripFraction float64 `json:"roundTripFraction"`
	} `json:"validation"`
	Joins   json.RawMessage `json:"joins"`
	Sources json.RawMessage `json:"sources"`
}

type Data struct {
	Span          Span
	Meta          Meta
	Regions       []Region
	Metrics       []*Metric
	Population    *Metric
	CohortShare   []float32 // [region][slot][year]
	CohortFemale  []float32
	CohortQuality []uint8 // [region][year]
}

func (d *Data) R() int { return len(d.Regions) }

func floats(path string, n int) ([]float32, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(b) != n*4 {
		return nil, fmt.Errorf("%s: %d bytes, want %d", path, len(b), n*4)
	}
	out := make([]float32, n)
	for i := range out {
		out[i] = math.Float32frombits(binary.LittleEndian.Uint32(b[i*4:]))
	}
	return out, nil
}

func readJSON(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

// Load reads config/ and tools/interim/ below root.
func Load(root string) (*Data, error) {
	d := &Data{}
	dir := filepath.Join(root, "tools", "interim")
	if err := readJSON(filepath.Join(root, "config", "span.json"), &d.Span); err != nil {
		return nil, err
	}
	if err := readJSON(filepath.Join(dir, "meta.json"), &d.Meta); err != nil {
		return nil, err
	}
	for _, raw := range d.Meta.Regions {
		var r Region
		if err := json.Unmarshal(raw, &r); err != nil {
			return nil, err
		}
		d.Regions = append(d.Regions, r)
	}
	cells := d.R() * d.Meta.Years
	for _, id := range d.Meta.Metrics {
		m := &Metric{}
		b, err := os.ReadFile(filepath.Join(root, "config", "metrics", id+".json"))
		if err != nil {
			return nil, err
		}
		m.Raw = b
		if err := json.Unmarshal(b, &m.Config); err != nil {
			return nil, err
		}
		if m.Values, err = floats(filepath.Join(dir, "metric_"+id+".f32"), cells); err != nil {
			return nil, err
		}
		if m.Quality, err = os.ReadFile(filepath.Join(dir, "metric_"+id+".q8")); err != nil {
			return nil, err
		}
		if id == "population" {
			d.Population = m
		}
		d.Metrics = append(d.Metrics, m)
	}
	if d.Population == nil {
		return nil, fmt.Errorf("the population metric is required: it sets every strand's thickness")
	}
	sort.Slice(d.Metrics, func(i, j int) bool { return d.Metrics[i].Config.Order < d.Metrics[j].Config.Order })
	var err error
	if d.CohortShare, err = floats(filepath.Join(dir, "cohort_share.f32"), cells*d.Meta.Slots); err != nil {
		return nil, err
	}
	if d.CohortFemale, err = floats(filepath.Join(dir, "cohort_female.f32"), cells*d.Meta.Slots); err != nil {
		return nil, err
	}
	d.CohortQuality, err = os.ReadFile(filepath.Join(dir, "cohort_quality.q8"))
	return d, err
}
