"""Reference for spec/whiteboard.md: writes spec/fixtures/whiteboard/board.json.

The expected values here are what every client (Go, web, C++, Kotlin) must produce.
"""
import colorsys, json, math, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAL = [('blue', '#1D4ED8'), ('purple', '#6D28D9'), ('red', '#B91C1C'), ('green', '#15803D'),
       ('yellow', '#A16207'), ('orange', '#C2410C'), ('teal', '#0F766E'), ('pink', '#BE185D'),
       ('ice', '#0E7490'), ('gray', '#57534E')]

def hsl(h):
    h = h.lstrip('#'); r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    hh, l, s = colorsys.rgb_to_hls(r, g, b); return hh * 360, s, l

def color_name(v, fallback):
    v = (v or '').strip()
    if v.lower() in dict(PAL): return v.lower()
    if not re.fullmatch(r'#[0-9a-fA-F]{6}', v): return fallback
    H, S, L = hsl(v)
    if S < 0.18 or L > 0.97 or L < 0.05: return 'gray'
    return min(PAL[:-1], key=lambda p: min(abs(H - hsl(p[1])[0]), 360 - abs(H - hsl(p[1])[0])))[0]

def r1(v):  # round to 0.1, half up, the same in every language
    return math.floor(v * 10 + 0.5) / 10

def runs(text):
    return [{'text': text}] if text else []

WEB_COLORS = {'amber': 'yellow', 'blue': 'blue', 'green': 'green', 'purple': 'purple', 'rose': 'pink'}

def from_android(d):
    out, z = {}, 0
    for s in d.get('sections', []):
        out['wb:' + s['id']] = {'kind': 'frame', 'x': r1(s['x']), 'y': r1(s['y']), 'w': r1(s.get('width', 420)),
                                'h': r1(s.get('height', 320)), 'z': z, 'title': s.get('title', ''),
                                'color': color_name(s.get('colorHex'), 'gray')}
        z += 1
    for n in d.get('nodes', []):
        c = n['content']; t = c.get('type')
        base = {'x': r1(n['x']), 'y': r1(n['y']), 'w': r1(n.get('width', 240)), 'h': r1(n.get('height', 150)), 'z': z}
        if t == 'object_card':
            e = {'kind': 'object', **base, 'object_id': c['objectId'],
                 'view': 'compact' if c.get('viewMode') == 'COMPACT' else 'card'}
        elif t == 'sticky':
            e = {'kind': 'note', **base, 'runs': runs(c.get('text', '')), 'color': color_name(c.get('colorHex'), 'yellow')}
        else:
            e = {'kind': 'text', **base, 'runs': runs(c.get('text', '')), 'size': c.get('fontSize', 18),
                 'color': color_name(c.get('colorHex'), 'gray')}
        out['wb:' + n['id']] = e; z += 1
    for s in d.get('strokes', []):
        pts = s.get('points', [])
        if not pts: continue
        x0, y0 = min(p['x'] for p in pts), min(p['y'] for p in pts)
        flat = []
        for p in pts: flat += [r1(p['x'] - x0), r1(p['y'] - y0), r1(p.get('pressure', 1.0))]
        out['wb:' + s['id']] = {'kind': 'ink', 'x': r1(x0), 'y': r1(y0), 'z': z,
                                'tool': 'highlighter' if s.get('isHighlighter') else 'pen',
                                'color': color_name(s.get('colorHex'), 'gray'), 'width': r1(s.get('strokeWidth', 3.5)),
                                'points': flat}
        z += 1
    for c in d.get('connectors', []):
        out['wb:' + c['id']] = {'kind': 'edge', 'from': c['fromNodeId'], 'to': c['toNodeId'], 'label': c.get('label', ''),
                                'style': 'dashed' if c.get('style') == 'DASHED' else 'solid',
                                'directed': c.get('directed', True), 'color': color_name(c.get('colorHex'), 'gray')}
    return out

def from_web(d):
    out = {}
    for z, n in enumerate(d.get('nodes', [])):
        base = {'x': r1(n.get('x', 40)), 'y': r1(n.get('y', 40)), 'w': r1(n.get('w', 200)), 'h': r1(n.get('h', 110)), 'z': z}
        k = n.get('kind')
        if k == 'object':
            e = {'kind': 'object', **base, 'object_id': n.get('objectId', ''), 'view': 'card'}
        elif k == 'frame':
            e = {'kind': 'frame', **base, 'title': n.get('text', ''), 'color': WEB_COLORS.get(n.get('color'), 'gray')}
        else:
            e = {'kind': 'note', **base, 'runs': runs(n.get('text', '')), 'color': WEB_COLORS.get(n.get('color'), 'yellow')}
        out['wb:' + n['id']] = e
    for e in d.get('edges', []):
        out['wb:' + e['id']] = {'kind': 'edge', 'from': e['from'], 'to': e['to'], 'label': '', 'style': 'solid',
                                'directed': True, 'color': 'gray'}
    return out

android = {'id': 'board-a', 'viewport': {'panX': 10, 'panY': -4, 'zoom': 1.5},
  'sections': [{'id': 's1', 'title': 'Electromecánica', 'x': 100, 'y': 0, 'width': 700, 'height': 420, 'colorHex': '#8E8E93'}],
  'nodes': [
    {'id': 'n1', 'x': 120.04, 'y': 80, 'width': 240, 'height': 150, 'zIndex': 0, 'content': {'type': 'object_card', 'objectId': 'obj-mecanica', 'viewMode': 'DETAILED'}},
    {'id': 'n2', 'x': 420, 'y': 80.26, 'zIndex': 1, 'content': {'type': 'object_card', 'objectId': 'obj-electronica', 'viewMode': 'COMPACT'}},
    {'id': 'n3', 'x': 260, 'y': 300, 'width': 190, 'height': 190, 'content': {'type': 'sticky', 'text': 'Su fusión es la electromecánica', 'colorHex': '#FFD666'}},
    {'id': 'n4', 'x': 120, 'y': 20, 'width': 300, 'height': 40, 'content': {'type': 'text', 'text': 'Ideas', 'fontSize': 24, 'colorHex': '#FFFFFF'}}],
  'connectors': [{'id': 'c1', 'fromNodeId': 'n1', 'toNodeId': 'n2', 'label': 'se fusiona con', 'style': 'DASHED', 'colorHex': '#3E58EB', 'directed': True}],
  'strokes': [{'id': 'k1', 'points': [{'x': 500.12, 'y': 300, 'pressure': 0.42}, {'x': 510, 'y': 296.55, 'pressure': 0.6}, {'x': 522.3, 'y': 301, 'pressure': 1}],
               'colorHex': '#2AA7EE', 'strokeWidth': 3.5, 'isHighlighter': False},
              {'id': 'k2', 'points': [], 'colorHex': '#FFFFFF'}]}
web = {'id': 'board-w', 'nodes': [
    {'id': 'w1', 'kind': 'note', 'x': 40, 'y': 40, 'w': 200, 'h': 110, 'text': 'Repasar', 'color': 'amber'},
    {'id': 'w2', 'kind': 'object', 'x': 300, 'y': 60, 'w': 220, 'h': 120, 'objectId': 'obj-libro'},
    {'id': 'w3', 'kind': 'frame', 'x': 0, 'y': 0, 'w': 600, 'h': 400, 'text': 'Lectura', 'color': 'rose'},
    {'id': 'w4', 'kind': 'note', 'x': 60, 'y': 200}],
  'edges': [{'id': 'e1', 'from': 'w1', 'to': 'w2'}]}

board = {'wb:z2': {'kind': 'object', 'x': 0, 'y': 0, 'w': 240, 'h': 150, 'z': 2, 'object_id': 'obj-b', 'view': 'card'},
         'wb:a1': {'kind': 'note', 'x': 10, 'y': 10, 'w': 190, 'h': 190, 'z': 1, 'color': 'yellow',
                   'runs': [{'text': 'ver '}, {'text': 'Mecánica', 'object_id': 'obj-mecanica'}]},
         'wb:b1': {'kind': 'object', 'x': 300, 'y': 0, 'w': 240, 'h': 150, 'z': 1, 'object_id': 'obj-a', 'view': 'compact'},
         'wb:e9': {'kind': 'edge', 'from': 'a1', 'to': 'b1', 'label': '', 'style': 'solid', 'directed': True, 'color': 'gray'},
         'wb:f0': {'kind': 'frame', 'x': -20, 'y': -20, 'w': 700, 'h': 300, 'z': 0, 'title': 'Grupo', 'color': 'gray'},
         'wb:x7': {'kind': 'sticker3d', 'x': 0, 'y': 0, 'z': 9, 'future': True},
         'wb:bad': 'not an element',
         'tags': ['ideas'], 'blocks': []}
order = sorted([k[3:] for k, v in board.items() if k.startswith('wb:') and isinstance(v, dict) and isinstance(v.get('kind'), str)],
               key=lambda i: (board['wb:' + i].get('z', 0) if board['wb:' + i]['kind'] != 'edge' else 1e9, i))

fx = {'name': 'whiteboard',
      'legacy': [{'from': 'android', 'canvas_data': android, 'expect': from_android(android)},
                 {'from': 'web', 'canvas_data': web, 'expect': from_web(web)}],
      'elements': {'properties': board, 'expect_ids': order,
                   'note': 'Edges after every other element; the rest by z then id. Unknown kinds are kept and listed; values that are not objects with a kind are not elements.'}}
(ROOT / 'spec/fixtures/whiteboard/board.json').write_text(json.dumps(fx, ensure_ascii=False, indent=1) + '\n')
links = {'name': 'links of a whiteboard: placed objects and mentions inside board notes; never edges or ink',
         'object': {'id': 'wb-1', 'type_id': 'whiteboard', 'title': 'Pizarra', 'hlc': '0000000000001-0000-aaaaaaaa',
                    'properties': {k: v for k, v in board.items()}, 'property_links': ['tag_ideas']},
         'expect_links': ['obj-a', 'obj-b', 'obj-mecanica'], 'expect_property_links': ['tag_ideas']}
(ROOT / 'spec/fixtures/links/derive_whiteboard.json').write_text(json.dumps(links, ensure_ascii=False, indent=2) + '\n')
print('ok', order)
