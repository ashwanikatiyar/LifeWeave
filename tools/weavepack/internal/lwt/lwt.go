// Package lwt writes and reads .lwt tiles: a gzip stream holding a JSON header and column arrays.
// docs/lwt-format.md is the contract; @lifeweave/data has the TypeScript reader.
package lwt

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
)

const (
	Magic   = "LWT1"
	NoValue = 0xFFFF // u16 columns: no source has a value here
	U16Max  = 0xFFFE
)

// Column describes one array. Values are region-major, then slot, then time.
type Column struct {
	ID        string      `json:"id"`
	Type      string      `json:"type"` // f32 | u16 | u8
	Offset    int         `json:"offset"`
	Count     int         `json:"count"`
	Slots     int         `json:"slots"`
	Predictor string      `json:"predictor,omitempty"` // "delta": running difference along time, modulo 2^16
	Range     *[2]float64 `json:"range,omitempty"`     // u16 0..65534 maps linearly onto this
	Scale     string      `json:"scale,omitempty"`     // "log": the range is in natural-log space
}

type Header struct {
	Kind    string   `json:"kind"` // tile | overview
	Level   int      `json:"level"`
	Index   int      `json:"index"`
	Group   string   `json:"group"`
	Start   int      `json:"start"`
	Step    int      `json:"step"`
	Samples int      `json:"samples"`
	Regions int      `json:"regions"`
	Years   []int    `json:"years,omitempty"` // overview only: the uneven keyframes
	Columns []Column `json:"columns"`
}

type Writer struct {
	Header Header
	body   bytes.Buffer
}

func (w *Writer) add(c Column, data any) {
	for w.body.Len()%4 != 0 {
		w.body.WriteByte(0)
	}
	c.Offset = w.body.Len()
	_ = binary.Write(&w.body, binary.LittleEndian, data)
	w.Header.Columns = append(w.Header.Columns, c)
}

func (w *Writer) F32(id string, v []float32) {
	w.add(Column{ID: id, Type: "f32", Count: len(v), Slots: 1}, v)
}

func (w *Writer) U8(id string, v []uint8) {
	w.add(Column{ID: id, Type: "u8", Count: len(v), Slots: 1}, v)
}

// U16 stores values already normalised to 0..1 (NaN = no value), delta-coded along each run of n samples.
func (w *Writer) U16(id string, norm []float64, slots, n int, rng [2]float64, scale string) {
	out := make([]uint16, len(norm))
	prev := uint16(0)
	for i, v := range norm {
		if i%n == 0 {
			prev = 0
		}
		q := Quantise(v)
		out[i] = q - prev
		prev = q
	}
	w.add(Column{ID: id, Type: "u16", Count: len(norm), Slots: slots, Predictor: "delta", Range: &rng, Scale: scale}, out)
}

func Quantise(v float64) uint16 {
	if math.IsNaN(v) {
		return NoValue
	}
	return uint16(math.Round(math.Max(0, math.Min(1, v)) * U16Max))
}

func (w *Writer) Bytes() ([]byte, error) {
	head, err := json.Marshal(w.Header)
	if err != nil {
		return nil, err
	}
	for (8+len(head))%8 != 0 {
		head = append(head, ' ')
	}
	var out bytes.Buffer
	gz, _ := gzip.NewWriterLevel(&out, gzip.BestCompression)
	gz.Write([]byte(Magic))
	binary.Write(gz, binary.LittleEndian, uint32(len(head)))
	gz.Write(head)
	gz.Write(w.body.Bytes())
	if err := gz.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// Tile is a decoded file. Get returns values in the column's own units (NaN = no value).
type Tile struct {
	Header Header
	body   []byte
}

func Read(b []byte) (*Tile, error) {
	gz, err := gzip.NewReader(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	raw, err := io.ReadAll(gz)
	if err != nil {
		return nil, err
	}
	if len(raw) < 8 || string(raw[:4]) != Magic {
		return nil, fmt.Errorf("not an LWT1 file")
	}
	n := int(binary.LittleEndian.Uint32(raw[4:]))
	t := &Tile{body: raw[8+n:]}
	return t, json.Unmarshal(raw[8:8+n], &t.Header)
}

func (t *Tile) Get(id string) []float64 {
	for _, c := range t.Header.Columns {
		if c.ID != id {
			continue
		}
		out := make([]float64, c.Count)
		b := t.body[c.Offset:]
		prev := uint16(0)
		for i := range out {
			switch c.Type {
			case "f32":
				out[i] = float64(math.Float32frombits(binary.LittleEndian.Uint32(b[i*4:])))
			case "u8":
				out[i] = float64(b[i])
			case "u16":
				if i%t.Header.Samples == 0 {
					prev = 0
				}
				prev += binary.LittleEndian.Uint16(b[i*2:])
				if prev == NoValue {
					out[i] = math.NaN()
					continue
				}
				v := c.Range[0] + float64(prev)/U16Max*(c.Range[1]-c.Range[0])
				if c.Scale == "log" {
					v = math.Exp(v)
				}
				out[i] = v
			}
		}
		return out
	}
	return nil
}
