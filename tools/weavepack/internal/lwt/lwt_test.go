package lwt

import (
	"math"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	w := &Writer{Header: Header{Kind: "tile", Samples: 4, Regions: 2}}
	pop := []float32{0, 1, 1e6, 1.4e9, 5, 6, 7, 8}
	norm := []float64{0, 0.25, math.NaN(), 1, math.NaN(), math.NaN(), 0.5, 0.123456}
	w.F32("population", pop)
	w.U8("quality:x", []uint8{0, 1, 2, 3, 255, 0, 0, 1})
	w.U16("metric:x", norm, 1, 4, [2]float64{0, 100}, "")
	w.U16("metric:log", norm, 1, 4, [2]float64{math.Log(200), math.Log(160000)}, "log")
	b, err := w.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	tile, err := Read(b)
	if err != nil {
		t.Fatal(err)
	}
	for i, v := range tile.Get("population") {
		if v != float64(pop[i]) {
			t.Errorf("population[%d] = %v", i, v)
		}
	}
	for i, v := range tile.Get("metric:x") {
		if math.IsNaN(norm[i]) != math.IsNaN(v) || (!math.IsNaN(v) && math.Abs(v-norm[i]*100) > 0.001) {
			t.Errorf("metric[%d] = %v, want %v", i, v, norm[i]*100)
		}
	}
	if v := tile.Get("metric:log")[3]; math.Abs(v-160000) > 1 {
		t.Errorf("log metric top = %v", v)
	}
	if tile.Get("nothing") != nil {
		t.Error("unknown columns must be nil")
	}
	if _, err := Read([]byte("<html>")); err == nil {
		t.Error("damaged input must be refused")
	}
}

func TestSameInputSameBytes(t *testing.T) {
	make := func() string {
		w := &Writer{Header: Header{Samples: 2, Regions: 1}}
		w.U16("a", []float64{0.1, 0.9}, 1, 2, [2]float64{0, 1}, "")
		b, _ := w.Bytes()
		return string(b)
	}
	if make() != make() {
		t.Error("packs must be byte-identical for identical input")
	}
}
