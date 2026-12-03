package simclient

import (
	"math"
	"strconv"
	"strings"
)

// TagPalette is the canonical hex of each palette name, in palette order (spec/object.md §Tag colours).
var TagPalette = []struct{ Name, Hex string }{
	{"blue", "#1D4ED8"}, {"purple", "#6D28D9"}, {"red", "#B91C1C"}, {"green", "#15803D"},
	{"yellow", "#A16207"}, {"orange", "#C2410C"}, {"teal", "#0F766E"}, {"pink", "#BE185D"},
	{"ice", "#0E7490"}, {"gray", "#57534E"},
}

// TagColorHex is the canonical hex a client stores for a palette name ("" for an unknown name).
func TagColorHex(name string) string {
	for _, p := range TagPalette {
		if p.Name == strings.ToLower(strings.TrimSpace(name)) {
			return p.Hex
		}
	}
	return ""
}

// TagColorName reads a stored colour as a palette name; "" means no colour (use TagDefaultColor).
func TagColorName(value string) string {
	v := strings.TrimSpace(value)
	if TagColorHex(v) != "" {
		return strings.ToLower(v)
	}
	h, s, l, ok := hexHSL(v)
	if !ok {
		return ""
	}
	if s < 0.18 || l > 0.97 || l < 0.05 {
		return "gray"
	}
	best, bestD := "", math.MaxFloat64
	for _, p := range TagPalette[:len(TagPalette)-1] {
		ph, _, _, _ := hexHSL(p.Hex)
		d := math.Abs(h - ph)
		d = math.Min(d, 360-d)
		if d < bestD {
			best, bestD = p.Name, d
		}
	}
	return best
}

// TagDefaultColor is the colour of a tag that has none: palette[sum of UTF-8 bytes of its key mod 9].
func TagDefaultColor(tagName string) string {
	sum := 0
	for _, b := range []byte(TagKey(tagName)) {
		sum += int(b)
	}
	return TagPalette[sum%9].Name
}

func hexHSL(v string) (h, s, l float64, ok bool) {
	if len(v) != 7 || v[0] != '#' {
		return 0, 0, 0, false
	}
	n, err := strconv.ParseUint(v[1:], 16, 32)
	if err != nil {
		return 0, 0, 0, false
	}
	r, g, b := float64(n>>16&0xff)/255, float64(n>>8&0xff)/255, float64(n&0xff)/255
	mx, mn := math.Max(r, math.Max(g, b)), math.Min(r, math.Min(g, b))
	l = (mx + mn) / 2
	if mx == mn {
		return 0, 0, l, true
	}
	d := mx - mn
	if l > 0.5 {
		s = d / (2 - mx - mn)
	} else {
		s = d / (mx + mn)
	}
	switch mx {
	case r:
		h = math.Mod((g-b)/d, 6)
	case g:
		h = (b-r)/d + 2
	default:
		h = (r-g)/d + 4
	}
	h *= 60
	if h < 0 {
		h += 360
	}
	return h, s, l, true
}
