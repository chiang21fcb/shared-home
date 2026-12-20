"""Generate formal PWA & iOS/Android home-screen icons from approved 1F WebP artwork."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public" / "assets"
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)


def make_base_icon(size: int = 512, maskable: bool = False) -> Image.Image:
    # Warm storybook cream radial gradient background (#FAF3E3 -> #EAD8BC)
    img = Image.new("RGBA", (size, size), (250, 243, 227, 255))
    px = img.load()
    cx = cy = size / 2.0
    max_r = (size * 0.72)
    for y in range(size):
        for x in range(size):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
            t = min(1.0, d / max_r)
            t = t * t
            r = int(252 - t * 18)
            g = int(245 - t * 27)
            b = int(230 - t * 38)
            px[x, y] = (r, g, b, 255)

    draw = ImageDraw.Draw(img, "RGBA")

    # Soft warm sun/lamp halo behind the golden dog
    halo_r = int(size * (0.31 if maskable else 0.37))
    halo_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo_layer, "RGBA")
    hd.ellipse(
        (cx - halo_r, cy - halo_r * 0.95, cx + halo_r, cy + halo_r * 1.05),
        fill=(255, 224, 168, 125),
    )
    halo_layer = halo_layer.filter(ImageFilter.GaussianBlur(radius=size * 0.04))
    img = Image.alpha_composite(img, halo_layer)

    # Decorative stitched storybook warm-brown inner frame (subtle, inside safe zone for non-maskable)
    if not maskable:
        pad = int(size * 0.055)
        rad = int(size * 0.16)
        draw = ImageDraw.Draw(img, "RGBA")
        draw.rounded_rectangle(
            (pad, pad, size - pad, size - pad),
            radius=rad,
            outline=(92, 67, 50, 145),
            width=max(2, int(size * 0.016)),
        )

    # Place formal approved Golden Dog (pet_g01_yellowdog_happy.webp) centered cleanly
    dog = Image.open(ASSETS / "pets" / "pet_g01_yellowdog_happy.webp").convert("RGBA")
    bbox = dog.getbbox()
    if bbox:
        dog = dog.crop(bbox)

    # Safe scale: maskable keeps subject cleanly inside the inner 68% circle!
    target_h = int(size * (0.52 if maskable else 0.64))
    scale = target_h / dog.height
    dog_w = int(round(dog.width * scale))
    dog_h = int(round(dog.height * scale))
    dog_resized = dog.resize((dog_w, dog_h), Image.Resampling.LANCZOS)

    # Subtle soft floor shadow under paws
    shadow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer, "RGBA")
    sw = int(dog_w * 0.72)
    sh = int(size * 0.065)
    dog_top = int(cy - dog_h * 0.44)
    dog_bottom = dog_top + dog_h
    sd.ellipse(
        (cx - sw / 2, dog_bottom - sh * 0.65, cx + sw / 2, dog_bottom + sh * 0.45),
        fill=(74, 53, 40, 58),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=size * 0.016))
    img = Image.alpha_composite(img, shadow_layer)

    img.alpha_composite(dog_resized, (int(cx - dog_w / 2), dog_top))

    # Small charming sun-moon antipode emblem in top-right safe area
    emblem = Image.open(ASSETS / "trinkets" / "trinket_sun_moon.webp").convert("RGBA")
    eb = emblem.getbbox()
    if eb:
        emblem = emblem.crop(eb)
    e_size = int(size * (0.16 if maskable else 0.19))
    e_scale = e_size / max(emblem.width, emblem.height)
    emblem_r = emblem.resize(
        (int(round(emblem.width * e_scale)), int(round(emblem.height * e_scale))),
        Image.Resampling.LANCZOS,
    )
    ex = int(size * (0.63 if maskable else 0.69))
    ey = int(size * (0.18 if maskable else 0.12))
    img.alpha_composite(emblem_r, (ex, ey))

    return img.convert("RGB")


def main() -> None:
    icon_512 = make_base_icon(512, maskable=False)
    icon_512.save(OUT / "icon-512.png", optimize=True)
    icon_512.resize((192, 192), Image.Resampling.LANCZOS).save(OUT / "icon-192.png", optimize=True)
    icon_512.resize((180, 180), Image.Resampling.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)
    icon_512.resize((32, 32), Image.Resampling.LANCZOS).save(OUT / "favicon-32.png", optimize=True)

    maskable_512 = make_base_icon(512, maskable=True)
    maskable_512.save(OUT / "icon-maskable-512.png", optimize=True)
    print("Generated 5 formal PWA icons in", OUT)


if __name__ == "__main__":
    main()
