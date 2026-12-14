"""Prepara las imágenes del catálogo de Fix Art.

    python tools/preparar-catalogo.py            # solo crea las que faltan
    python tools/preparar-catalogo.py --forzar   # las vuelve a crear todas
    python tools/preparar-catalogo.py pinscher   # solo esa (por id)

Lee src/catalogo.json y, para cada trabajo, toma su archivo original de la carpeta
Escritorio/Pc/Fix Art (o la que indique la variable FIXART_ORIGEN):

- PNG con fondo transparente: se usa tal cual.
- PNG/JPG con fondo liso: se le quita el fondo automáticamente.
- 3MF de Bambu Studio: se usa la vista previa que guarda el propio archivo.

y lo monta sobre una tarjeta con los colores de la marca. Guarda dos tamaños en
assets/img/catalogo/<categoría>/: <id>.webp (1000 px, para el visor) y <id>-480.webp
(para la cuadrícula). Necesita Pillow, numpy y scipy:  pip install pillow numpy scipy
"""
import io
import json
import os
import sys
import zipfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIGEN = os.environ.get('FIXART_ORIGEN', os.path.expanduser('~/OneDrive/Escritorio/Pc/Fix Art'))
DESTINO = os.path.join(RAIZ, 'assets', 'img', 'catalogo')
S = 1000  # lado de la imagen grande
AZUL = (20, 33, 61)


# ---------- Cargar ----------
def cargar(ruta):
    p = os.path.join(ORIGEN, ruta)
    if p.lower().endswith('.3mf'):
        z = zipfile.ZipFile(p)
        nombres = [n for n in z.namelist() if n.lower().startswith('metadata/plate_') and n.endswith('.png')]
        elegido = 'Metadata/plate_1.png' if 'Metadata/plate_1.png' in nombres else sorted(nombres)[0]
        return Image.open(io.BytesIO(z.read(elegido))).convert('RGBA')
    im = Image.open(p)
    im.draft('RGB', (2200, 2200))  # JPG grandes: carga reducida
    im = im.convert('RGBA')
    if max(im.size) > 2200:
        im.thumbnail((2200, 2200), Image.LANCZOS)
    return im


def tiene_transparencia(im):
    a = np.asarray(im.getchannel('A'))
    borde = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    return borde.mean() < 128


def quitar_fondo(im, tolerancia=24):
    """Quita un fondo liso (blanco, gris…) conectado con los bordes de la imagen."""
    rgb = np.asarray(im.convert('RGB')).astype(np.int16)
    borde = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    fondo = np.median(borde, axis=0)
    parecido = np.abs(rgb - fondo).max(axis=2) < tolerancia
    etiquetas, _ = ndimage.label(parecido)
    tocan = np.unique(np.concatenate([etiquetas[0], etiquetas[-1], etiquetas[:, 0], etiquetas[:, -1]]))
    es_fondo = np.isin(etiquetas, tocan[tocan > 0])
    es_fondo = ndimage.binary_opening(es_fondo, iterations=1)
    # Se queda con la figura principal: descarta manchitas sueltas que agrandarían el recorte
    partes, n = ndimage.label(~es_fondo)
    if n > 1:
        areas = ndimage.sum(np.ones_like(partes), partes, index=range(1, n + 1))
        grandes = [i + 1 for i, a in enumerate(areas) if a >= areas.max() * .15]
        es_fondo = ~np.isin(partes, grandes)
    alfa = Image.fromarray(np.where(es_fondo, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1))
    out = im.copy()
    out.putalpha(alfa)
    return out


def recortar(im):
    # Las líneas muy finas (marcos casi invisibles) no cuentan para el recorte
    a = ndimage.binary_opening(np.asarray(im.getchannel('A')) > 14, iterations=2)
    ys, xs = np.where(a)
    if not len(xs):
        return im
    return im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def lado_a_lado(imgs, separacion=0.06):
    alto = max(i.height for i in imgs)
    imgs = [i.resize((round(i.width * alto / i.height), alto), Image.LANCZOS) for i in imgs]
    sep = round(alto * separacion)
    out = Image.new('RGBA', (sum(i.width for i in imgs) + sep * (len(imgs) - 1), alto), (0, 0, 0, 0))
    x = 0
    for i in imgs:
        out.alpha_composite(i, (x, alto - i.height))
        x += i.width + sep
    return out


# ---------- Tarjeta de fondo ----------
def resplandor(color, cx, cy, radio, fuerza):
    y, x = np.mgrid[0:S, 0:S]
    d = np.sqrt((x - cx * S) ** 2 + (y - cy * S) ** 2) / (radio * S)
    a = np.clip(1 - d, 0, 1) ** 2 * fuerza
    capa = np.zeros((S, S, 4), np.uint8)
    capa[..., :3] = color
    capa[..., 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(capa)


_FONDO = None


def fondo():
    global _FONDO
    if _FONDO is None:
        t = np.linspace(0, 1, S)[:, None]
        arriba, abajo = np.array([255, 255, 255]), np.array([234, 238, 247])
        grad = (arriba * (1 - t) + abajo * t)[:, None, :].repeat(S, axis=1)
        img = Image.fromarray(grad.astype(np.uint8)).convert('RGBA')
        img.alpha_composite(resplandor((252, 163, 17), .86, .12, .62, .16))
        img.alpha_composite(resplandor((59, 91, 219), .1, .95, .7, .10))
        # Puntitos de la marca
        puntos = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(puntos)
        for yy in range(14, S, 28):
            for xx in range(14, S, 28):
                d.ellipse((xx - 1.6, yy - 1.6, xx + 1.6, yy + 1.6), fill=(*AZUL, 13))
        img.alpha_composite(puntos)
        _FONDO = img
    return _FONDO.copy()


def sombra_suelo(tarjeta, x0, x1, y):
    capa = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ancho = (x1 - x0) * .42
    cx = (x0 + x1) / 2
    ImageDraw.Draw(capa).ellipse((cx - ancho, y - 16, cx + ancho, y + 16), fill=(*AZUL, 70))
    tarjeta.alpha_composite(capa.filter(ImageFilter.GaussianBlur(20)))


def montar(obj, ancho_max=.80, alto_max=.76, sombra='suelo'):
    t = fondo()
    escala = min(ancho_max * S / obj.width, alto_max * S / obj.height)
    nuevo = obj.resize((max(1, round(obj.width * escala)), max(1, round(obj.height * escala))), Image.LANCZOS)
    if escala > 1.3:
        nuevo = nuevo.filter(ImageFilter.UnsharpMask(radius=1.4, percent=55, threshold=2))
    x = (S - nuevo.width) // 2
    y = round(S * .5 - nuevo.height / 2)
    if sombra == 'suelo':
        sombra_suelo(t, x, x + nuevo.width, y + nuevo.height - 4)
    else:  # sombra paralela, para diseños planos
        capa = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        m = nuevo.getchannel('A').point(lambda v: 90 if v > 0 else 0)
        capa.paste(Image.new('RGBA', nuevo.size, (*AZUL, 255)), (x + 8, y + 22), m)
        t.alpha_composite(capa.filter(ImageFilter.GaussianBlur(22)))
    t.alpha_composite(nuevo, (x, y))
    return t


def esquinas(im, radio):
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radio, fill=255)
    out = im.convert('RGBA')
    out.putalpha(m)
    return out


# ---------- Tapar datos (placas, etc.) ----------
def tapar(img, zonas):
    """Difumina zonas [x0, y0, x1, y1] (proporción 0-1 de la imagen final): placas de vehículos, etc."""
    img = img.convert('RGB')
    for x0, y0, x1, y1 in zonas:
        caja = tuple(round(v * S) for v in (x0, y0, x1, y1))
        w, h = caja[2] - caja[0], caja[3] - caja[1]
        trozo = img.crop(caja)
        # Pixelado + desenfoque: el número queda ilegible pero conserva el color de la placa
        chico = trozo.resize((max(1, w // 14), max(1, h // 14)), Image.BILINEAR)
        borroso = chico.resize((w, h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(max(2, h / 6)))
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), round(min(w, h) * .25), fill=255)
        img.paste(borroso, caja[:2], m.filter(ImageFilter.GaussianBlur(1.5)))
    return img


# ---------- Por tipo ----------
def preparar(item):
    img = preparar_base(item)
    return tapar(img, item['tapar']) if item.get('tapar') else img


def preparar_base(item):
    origenes = item['origen'] if isinstance(item['origen'], list) else [item['origen']]
    modo = item.get('modo', 'recorte')
    imgs = [cargar(o) for o in origenes]
    if modo == 'foto':
        im = imgs[0].convert('RGB')
        lado = min(im.size)
        x, y = (im.width - lado) // 2, (im.height - lado) // 2
        return im.crop((x, y, x + lado, y + lado)).resize((S, S), Image.LANCZOS)
    if modo == 'plano':
        imgs = [esquinas(i.convert('RGB'), round(min(i.size) * .035)) for i in imgs]
        obj = lado_a_lado(imgs, .08) if len(imgs) > 1 else imgs[0]
        return montar(obj, .78, .78, sombra='paralela').convert('RGB')
    limpias = [recortar(i if tiene_transparencia(i) else quitar_fondo(i)) for i in imgs]
    obj = lado_a_lado(limpias) if len(limpias) > 1 else limpias[0]
    return montar(obj).convert('RGB')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    forzar = '--forzar' in sys.argv
    with open(os.path.join(RAIZ, 'src', 'catalogo.json'), encoding='utf8') as f:
        datos = json.load(f)
    hechos = 0
    for item in datos['items']:
        if args and item['id'] not in args:
            continue
        carpeta = os.path.join(DESTINO, item['cat'])
        grande = os.path.join(carpeta, item['id'] + '.webp')
        if os.path.exists(grande) and not forzar and not args:
            continue
        os.makedirs(carpeta, exist_ok=True)
        try:
            img = preparar(item)
        except FileNotFoundError as e:
            print(f"  FALTA el original de {item['id']}: {e.filename}")
            continue
        img.save(grande, 'WEBP', quality=82, method=6)
        img.resize((480, 480), Image.LANCZOS).save(os.path.join(carpeta, item['id'] + '-480.webp'), 'WEBP', quality=80, method=6)
        hechos += 1
        print('  listo:', item['cat'] + '/' + item['id'])
    # Borra imágenes de trabajos que ya no están en el catálogo
    ids = {(i['cat'], i['id']) for i in datos['items']}
    for cat in os.listdir(DESTINO) if os.path.isdir(DESTINO) else []:
        for archivo in os.listdir(os.path.join(DESTINO, cat)):
            base = archivo.removesuffix('.webp').removesuffix('-480')
            if (cat, base) not in ids:
                os.remove(os.path.join(DESTINO, cat, archivo))
                print('  borrada (ya no está en el catálogo):', cat + '/' + archivo)
    print(f'Imágenes creadas: {hechos}')


if __name__ == '__main__':
    main()
