// weavepack validates the harmonised data and writes the static packs the app reads.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"

	"lifeweave/weavepack/internal/interim"
	"lifeweave/weavepack/internal/lwt"
	"lifeweave/weavepack/internal/pyramid"
	"lifeweave/weavepack/internal/validate"
)

type tileEntry struct {
	Level int    `json:"l"`
	Index int    `json:"i"`
	Group string `json:"g"`
	File  string `json:"f"`
	Bytes int    `json:"b"`
}

func main() {
	root := flag.String("root", "../..", "repository root")
	version := flag.String("version", "v1", "pack version; a new data release gets a new folder")
	flag.Parse()
	if err := run(*root, *version); err != nil {
		log.Fatal(err)
	}
}

func put(dir, stem string, b []byte) (string, error) {
	sum := sha256.Sum256(b)
	name := stem + "." + hex.EncodeToString(sum[:4]) + ".lwt"
	return name, os.WriteFile(filepath.Join(dir, name), b, 0o644)
}

func run(root, version string) error {
	d, err := interim.Load(root)
	if err != nil {
		return err
	}
	report := &validate.Report{}
	validate.Source(d, report)
	tiles, err := pyramid.Build(d)
	if err != nil {
		return err
	}
	overview, err := pyramid.Overview(d)
	if err != nil {
		return err
	}
	blobs := make([][]byte, len(tiles))
	for i, t := range tiles {
		blobs[i] = t.Bytes
	}
	if err := validate.RoundTrip(d, blobs, report); err != nil {
		return err
	}
	sort.SliceStable(report.Checks, func(i, j int) bool { return report.Checks[i].Name < report.Checks[j].Name })
	for _, c := range report.Checks {
		mark := "ok  "
		if !c.OK {
			mark = "FAIL"
		}
		fmt.Printf("%s %-52s %s\n", mark, c.Name, c.Detail)
	}
	if !report.OK() {
		return fmt.Errorf("data checks failed; nothing written")
	}

	out := filepath.Join(root, "data", "packs", version)
	if err := os.RemoveAll(out); err != nil {
		return err
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return err
	}
	total := len(overview)
	ov, err := put(out, "overview", overview)
	if err != nil {
		return err
	}
	entries := make([]tileEntry, 0, len(tiles))
	for _, t := range tiles {
		f, err := put(out, fmt.Sprintf("L%d-%d-%s", t.Key.Level, t.Key.Index, d.Span.RegionGroups[0]), t.Bytes)
		if err != nil {
			return err
		}
		total += len(t.Bytes)
		entries = append(entries, tileEntry{t.Key.Level, t.Key.Index, d.Span.RegionGroups[0], f, len(t.Bytes)})
	}
	metrics := make([]json.RawMessage, 0, len(d.Metrics))
	for _, m := range d.Metrics {
		metrics = append(metrics, m.Raw)
	}
	manifest, err := json.Marshal(map[string]any{
		"format": lwt.Magic, "version": version, "span": d.Span, "maxLevel": d.Span.MaxLevel(),
		"regions": d.Meta.Regions, "metrics": metrics, "overview": ov, "tiles": entries,
		"sources": d.Meta.Sources, "joins": d.Meta.Joins, "checks": report.Checks,
	})
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(out, "manifest.json"), manifest, 0o644); err != nil {
		return err
	}
	fmt.Printf("%d tiles, %.1f MB in all; overview %.0f KB, manifest %.0f KB\n", len(tiles), float64(total)/1e6, float64(len(overview))/1e3, float64(len(manifest))/1e3)
	return nil
}
