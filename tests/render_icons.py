import pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
svg = (root / "icon.svg").read_text()
with sync_playwright() as p:
    b = p.chromium.launch()
    for size in (192, 512):
        pg = b.new_page(viewport={"width": size, "height": size})
        pg.set_content(f"<body style='margin:0'><div style='width:{size}px;height:{size}px'>{svg.replace('<svg ', '<svg width=100% height=100% ')}</div>")
        pg.screenshot(path=str(root / "icons" / f"icon-{size}.png"))
    b.close()
