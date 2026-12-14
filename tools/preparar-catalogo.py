"""Prepara las fotos del catálogo de Fix Art.

    python tools/preparar-catalogo.py            # solo crea las que faltan
    python tools/preparar-catalogo.py --forzar   # las vuelve a crear todas
    python tools/preparar-catalogo.py maceta     # solo esa (por id)

Las fotos son imágenes GENERALES creadas con IA (no trabajos de clientes). Los
originales se guardan en tools/fotos-ia/<id>.jpg|.png|.webp (esa carpeta no se
sube a GitHub). Cada foto se deja cuadrada (si es apaisada se completa con el
mismo fondo, sin cortar nada) y se guardan dos tamaños en
assets/img/catalogo/<categoría>/: <id>.webp (1000 px, para el visor) y
<id>-480.webp (para la cuadrícula). Necesita Pillow:  pip install pillow
"""
import json
import os
import sys

from PIL import Image, ImageFilter

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIGEN = os.path.join(RAIZ, 'tools', 'fotos-ia')
DESTINO = os.path.join(RAIZ, 'assets', 'img', 'catalogo')
LADO = 1000


def buscar_original(id_):
    for ext in ('.png', '.jpg', '.jpeg', '.webp'):
        p = os.path.join(ORIGEN, id_ + ext)
        if os.path.exists(p):
            return p
    return None


def cuadrar(img):
    """Lleva la foto a un cuadrado sin recortar el producto."""
    img = img.convert('RGB')
    w, h = img.size
    if w == h:
        return img
    lado = max(w, h)
    x, y = (lado - w) // 2, (lado - h) // 2
    # El relleno es la propia foto estirada y muy desenfocada: el fondo continúa sin cortes.
    relleno = img.resize((lado, lado), Image.LANCZOS).filter(ImageFilter.GaussianBlur(lado / 18))
    lienzo = relleno.copy()
    lienzo.paste(img, (x, y))
    mascara = Image.new('L', (lado, lado), 0)
    mascara.paste(255, (x, y, x + w, y + h))
    mascara = mascara.filter(ImageFilter.GaussianBlur(lado / 60))
    return Image.composite(lienzo, relleno, mascara)


def preparar(item, forzar):
    carpeta = os.path.join(DESTINO, item['cat'])
    grande = os.path.join(carpeta, item['id'] + '.webp')
    chica = os.path.join(carpeta, item['id'] + '-480.webp')
    if not forzar and os.path.exists(grande) and os.path.exists(chica):
        return 'ya estaba'
    original = buscar_original(item['id'])
    if not original:
        return 'FALTA la foto original en tools/fotos-ia'
    os.makedirs(carpeta, exist_ok=True)
    img = cuadrar(Image.open(original)).resize((LADO, LADO), Image.LANCZOS)
    img.save(grande, 'WEBP', quality=82, method=6)
    img.resize((480, 480), Image.LANCZOS).save(chica, 'WEBP', quality=80, method=6)
    return 'lista'


def limpiar(datos):
    """Borra imágenes de trabajos que ya no están en el catálogo."""
    validos = {(i['cat'], i['id']) for i in datos['items']}
    if not os.path.isdir(DESTINO):
        return
    for cat in os.listdir(DESTINO):
        ruta = os.path.join(DESTINO, cat)
        if not os.path.isdir(ruta):
            continue
        for f in os.listdir(ruta):
            if not f.endswith('.webp'):
                continue
            base = f[:-5].removesuffix('-480')
            if (cat, base) not in validos:
                os.remove(os.path.join(ruta, f))
        if not os.listdir(ruta):
            os.rmdir(ruta)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    forzar = '--forzar' in sys.argv
    datos = json.load(open(os.path.join(RAIZ, 'src', 'catalogo.json'), encoding='utf8'))
    for item in datos['items']:
        if not args or item['id'] in args:
            print(f"{item['cat']}/{item['id']}: {preparar(item, forzar)}")
    limpiar(datos)


if __name__ == '__main__':
    main()
