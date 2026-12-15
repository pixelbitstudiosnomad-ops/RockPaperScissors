import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
html = (root/'public/index.html').read_text()
game = (root/'game.js').read_text()
bots = (root/'preview/bots.js').read_text()
tag = '<script src="socket.io/socket.io.js"></script>'
assert tag in html
pill = '''<style>.demo{position:fixed;left:12px;bottom:12px;z-index:40;background:var(--ink);color:var(--card);font-weight:800;font-size:13px;padding:6px 12px;border-radius:999px}#game:not(.hidden)~.demo{display:none}</style><div class="demo">Preview · 5 bots · voice works in the hosted game</div>'''
html = html.replace(tag, pill + '\n<script>\n' + game + '\n</script>\n<script>\n' + bots + '\n</script>')
html = html.replace('<title>Shoot! group rock paper scissors</title>', '<title>Shoot! group rock paper scissors</title>')
out = root/'dist'; out.mkdir(exist_ok=True)
(out/'preview.html').write_text(html)
print('ok', len(html))
