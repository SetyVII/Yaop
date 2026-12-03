package simclient

import (
	"math"
	"sort"
	"strings"
)

// Whiteboard contract (spec/whiteboard.md): each element is a property `wb:<id>`.

const boardPrefix = "wb:"

func round1(v float64) float64 { return math.Floor(v*10+0.5) / 10 }

func num(m map[string]any, k string, def float64) float64 {
	if f, ok := m[k].(float64); ok {
		return f
	}
	return def
}

func str(m map[string]any, k, def string) string {
	if s, ok := m[k].(string); ok {
		return s
	}
	return def
}

func colorOr(v any, fallback string) string {
	s, _ := v.(string)
	if n := TagColorName(s); n != "" {
		return n
	}
	return fallback
}

func textRuns(t string) []any {
	if t == "" {
		return []any{}
	}
	return []any{map[string]any{"text": t}}
}

// BoardElementIDs lists the elements of a board in screen order: by z then id, edges last.
func BoardElementIDs(props map[string]any) []string {
	type el struct {
		id   string
		edge bool
		z    float64
	}
	var els []el
	for k, v := range props {
		if !strings.HasPrefix(k, boardPrefix) {
			continue
		}
		m, ok := v.(map[string]any)
		if !ok {
			continue
		}
		kind, ok := m["kind"].(string)
		if !ok {
			continue
		}
		els = append(els, el{strings.TrimPrefix(k, boardPrefix), kind == "edge", num(m, "z", 0)})
	}
	sort.Slice(els, func(i, j int) bool {
		a, b := els[i], els[j]
		if a.edge != b.edge {
			return !a.edge
		}
		if !a.edge && a.z != b.z {
			return a.z < b.z
		}
		return a.id < b.id
	})
	out := make([]string, len(els))
	for i, e := range els {
		out[i] = e.id
	}
	return out
}

var webBoardColors = map[string]string{"amber": "yellow", "blue": "blue", "green": "green", "purple": "purple", "rose": "pink"}

func list(v any) []map[string]any {
	raw, _ := v.([]any)
	out := make([]map[string]any, 0, len(raw))
	for _, x := range raw {
		if m, ok := x.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

// BoardFromLegacy turns an old `canvas_data` (Android or web shape) into `wb:` properties.
func BoardFromLegacy(d map[string]any) map[string]any {
	out := map[string]any{}
	z := 0
	put := func(id string, e map[string]any) { out[boardPrefix+id] = e }
	box := func(m map[string]any, x, y, w, h string, dw, dh, dx, dy float64) map[string]any {
		return map[string]any{"x": round1(num(m, x, dx)), "y": round1(num(m, y, dy)), "w": round1(num(m, w, dw)), "h": round1(num(m, h, dh))}
	}
	if _, web := d["edges"]; web || !hasAndroidKeys(d) {
		for _, n := range list(d["nodes"]) {
			e := box(n, "x", "y", "w", "h", 200, 110, 40, 40)
			e["z"] = float64(z)
			switch n["kind"] {
			case "object":
				e["kind"], e["object_id"], e["view"] = "object", str(n, "objectId", ""), "card"
			case "frame":
				e["kind"], e["title"] = "frame", str(n, "text", "")
				e["color"] = orDefault(webBoardColors[str(n, "color", "")], "gray")
			default:
				e["kind"], e["runs"] = "note", textRuns(str(n, "text", ""))
				e["color"] = orDefault(webBoardColors[str(n, "color", "")], "yellow")
			}
			put(str(n, "id", ""), e)
			z++
		}
		for _, ed := range list(d["edges"]) {
			put(str(ed, "id", ""), map[string]any{"kind": "edge", "from": str(ed, "from", ""), "to": str(ed, "to", ""),
				"label": "", "style": "solid", "directed": true, "color": "gray"})
		}
		return out
	}
	for _, s := range list(d["sections"]) {
		e := box(s, "x", "y", "width", "height", 420, 320, 0, 0)
		e["kind"], e["z"], e["title"], e["color"] = "frame", float64(z), str(s, "title", ""), colorOr(s["colorHex"], "gray")
		put(str(s, "id", ""), e)
		z++
	}
	for _, n := range list(d["nodes"]) {
		c, _ := n["content"].(map[string]any)
		e := box(n, "x", "y", "width", "height", 240, 150, 0, 0)
		e["z"] = float64(z)
		switch str(c, "type", "") {
		case "object_card":
			view := "card"
			if str(c, "viewMode", "") == "COMPACT" {
				view = "compact"
			}
			e["kind"], e["object_id"], e["view"] = "object", str(c, "objectId", ""), view
		case "sticky":
			e["kind"], e["runs"], e["color"] = "note", textRuns(str(c, "text", "")), colorOr(c["colorHex"], "yellow")
		default:
			e["kind"], e["runs"], e["size"], e["color"] = "text", textRuns(str(c, "text", "")), num(c, "fontSize", 18), colorOr(c["colorHex"], "gray")
		}
		put(str(n, "id", ""), e)
		z++
	}
	for _, s := range list(d["strokes"]) {
		pts := list(s["points"])
		if len(pts) == 0 {
			continue
		}
		x0, y0 := math.Inf(1), math.Inf(1)
		for _, p := range pts {
			x0, y0 = math.Min(x0, num(p, "x", 0)), math.Min(y0, num(p, "y", 0))
		}
		flat := make([]any, 0, len(pts)*3)
		for _, p := range pts {
			flat = append(flat, round1(num(p, "x", 0)-x0), round1(num(p, "y", 0)-y0), round1(num(p, "pressure", 1)))
		}
		tool := "pen"
		if b, _ := s["isHighlighter"].(bool); b {
			tool = "highlighter"
		}
		put(str(s, "id", ""), map[string]any{"kind": "ink", "x": round1(x0), "y": round1(y0), "z": float64(z), "tool": tool,
			"color": colorOr(s["colorHex"], "gray"), "width": round1(num(s, "strokeWidth", 3.5)), "points": flat})
		z++
	}
	for _, c := range list(d["connectors"]) {
		style := "solid"
		if str(c, "style", "") == "DASHED" {
			style = "dashed"
		}
		directed := true
		if b, ok := c["directed"].(bool); ok {
			directed = b
		}
		put(str(c, "id", ""), map[string]any{"kind": "edge", "from": str(c, "fromNodeId", ""), "to": str(c, "toNodeId", ""),
			"label": str(c, "label", ""), "style": style, "directed": directed, "color": colorOr(c["colorHex"], "gray")})
	}
	return out
}

func hasAndroidKeys(d map[string]any) bool {
	for _, k := range []string{"sections", "strokes", "connectors"} {
		if _, ok := d[k]; ok {
			return true
		}
	}
	for _, n := range list(d["nodes"]) {
		if _, ok := n["content"]; ok {
			return true
		}
	}
	return false
}

func orDefault(v, def string) string {
	if v == "" {
		return def
	}
	return v
}

// boardLinks adds what a board's elements reference (spec/whiteboard.md §Links).
func boardLinks(props map[string]any, add func(string), walkRuns func(any)) {
	for k, v := range props {
		m, ok := v.(map[string]any)
		if !strings.HasPrefix(k, boardPrefix) || !ok {
			continue
		}
		switch m["kind"] {
		case "object":
			add(str(m, "object_id", ""))
		case "note", "text":
			walkRuns(m["runs"])
		}
	}
}
