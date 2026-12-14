// Fix Art — comportamiento del sitio (sin librerías externas).
(() => {
  const raiz = document.documentElement;
  const sinAnimar = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Pantalla de carga ----------
  // Solo se ve la primera vez por visita (sessionStorage); al navegar entre páginas no se repite.
  // Se quita en cuanto la página está lista para leerse (no espera a todas las imágenes).
  const cargador = document.querySelector('.cargador');
  if (cargador) {
    if (sessionStorage.getItem('fixart-cargado') || sinAnimar) {
      cargador.remove();
    } else {
      const inicio = performance.now();
      const ocultar = () => {
        const espera = Math.max(0, 450 - (performance.now() - inicio));
        setTimeout(() => {
          cargador.classList.add('oculto');
          sessionStorage.setItem('fixart-cargado', '1');
          setTimeout(() => cargador.remove(), 600);
        }, espera);
      };
      let hecho = false;
      const unaVez = () => { if (!hecho) { hecho = true; ocultar(); } };
      // Espera a las fuentes (para que el texto no "salte"), pero nunca más de 1,5 s.
      Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]).then(unaVez);
    }
  }

  // ---------- Transición al cambiar de página (navegadores sin View Transitions) ----------
  const tieneTransiciones = 'onpagereveal' in window;
  if (!tieneTransiciones && !sinAnimar) {
    document.body.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], {
      duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)',
    });
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a || a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname || a.hasAttribute('download')) return;
      e.preventDefault();
      document.body.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 220, fill: 'forwards' })
        .finished.then(() => { location.href = url.href; });
    });
    // Al volver con "atrás", la página puede quedar invisible: se restaura.
    addEventListener('pageshow', (e) => { if (e.persisted) document.body.getAnimations().forEach((a) => a.cancel()); });
  }

  // ---------- Cabecera ----------
  const cabecera = document.querySelector('.cabecera');
  const alDesplazar = () => raiz.classList.toggle('desplazado', scrollY > 30);
  alDesplazar();
  addEventListener('scroll', alDesplazar, { passive: true });

  const botonMenu = document.querySelector('.boton-menu');
  if (botonMenu) {
    botonMenu.addEventListener('click', () => {
      const abierto = cabecera.classList.toggle('abierta');
      botonMenu.setAttribute('aria-expanded', abierto);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { cabecera.classList.remove('abierta'); botonMenu.setAttribute('aria-expanded', 'false'); }
    });
  }

  // ---------- Aparición al bajar ----------
  const revelar = document.querySelectorAll('[data-revelar]');
  if ('IntersectionObserver' in window && !sinAnimar) {
    const obs = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('visible'); obs.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revelar.forEach((el) => obs.observe(el));
  } else {
    revelar.forEach((el) => el.classList.add('visible'));
  }

  // ---------- Imágenes: quitar el brillo de carga al terminar ----------
  document.querySelectorAll('.marco img').forEach((img) => {
    const listo = () => img.closest('.marco').classList.add('lista');
    if (img.complete && img.naturalWidth) listo();
    else { img.addEventListener('load', listo, { once: true }); img.addEventListener('error', listo, { once: true }); }
  });

  // ---------- Luz que sigue al mouse en las tarjetas ----------
  if (matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.tarjeta').forEach((t) => {
      t.addEventListener('pointermove', (e) => {
        const r = t.getBoundingClientRect();
        t.style.setProperty('--mx', `${e.clientX - r.left}px`);
        t.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
    });
  }

  // ---------- Números que cuentan hacia arriba (data-contar) ----------
  document.querySelectorAll('[data-contar]').forEach((el) => {
    const fin = Number(el.dataset.contar);
    if (sinAnimar || !('IntersectionObserver' in window)) return;
    el.textContent = '0';
    new IntersectionObserver(([en], obs) => {
      if (!en.isIntersecting) return;
      obs.disconnect();
      const t0 = performance.now();
      const paso = (t) => {
        const k = Math.min(1, (t - t0) / 1200);
        el.textContent = Math.round(fin * (1 - (1 - k) ** 3));
        if (k < 1) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    }).observe(el);
  });

  // ---------- Catálogo: categorías, buscador y visor ----------
  const catalogo = document.querySelector('.cat-principal');
  if (catalogo) {
    const botones = [...catalogo.querySelectorAll('.cat-filtros button')];
    const secciones = [...catalogo.querySelectorAll('.cat-seccion')];
    const piezas = [...catalogo.querySelectorAll('.pieza')];
    const buscador = catalogo.querySelector('.cat-buscar input');
    const estado = catalogo.querySelector('.cat-estado');
    const vacio = catalogo.querySelector('.cat-vacio');
    const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const visible = (p) => !p.classList.contains('oculta') && !p.closest('[hidden]');
    const enPantalla = (r) => r.bottom > -50 && r.top < innerHeight + 50;
    let categoria = 'todo';

    // Animación "FLIP": las piezas que siguen se deslizan a su nuevo lugar y las nuevas aparecen suaves.
    const animarCambio = (cambio) => {
      catalogo.classList.add('interactuado');
      if (sinAnimar) { cambio(); return; }
      const antes = new Map();
      piezas.forEach((p) => { if (visible(p)) { const r = p.getBoundingClientRect(); if (enPantalla(r)) antes.set(p, r); } });
      cambio();
      let n = 0;
      piezas.forEach((p) => {
        if (!visible(p)) return;
        const r = p.getBoundingClientRect();
        if (!enPantalla(r)) return;
        const a = antes.get(p);
        if (a) {
          const dx = a.left - r.left; const dy = a.top - r.top;
          if (Math.abs(dx) + Math.abs(dy) > 1) p.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)' });
        } else {
          p.animate([{ opacity: 0, transform: 'translateY(22px) scale(.95)' }, { opacity: 1, transform: 'none' }],
            { duration: 520, delay: Math.min(n++, 12) * 40, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
        }
      });
      secciones.forEach((s) => {
        const c = s.querySelector('.cat-cabecera');
        if (!s.hidden && enPantalla(c.getBoundingClientRect())) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
      });
    };

    const aplicar = () => {
      const texto = buscador.value.trim();
      const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
      let total = 0;
      secciones.forEach((s) => {
        const enCategoria = categoria === 'todo' || s.dataset.cat === categoria;
        let n = 0;
        s.querySelectorAll('.pieza').forEach((p) => {
          const tipo = s.dataset.tipoActivo || '';
          const ok = enCategoria && (!tipo || p.dataset.tipo === tipo) && palabras.every((w) => p.dataset.buscar.includes(w));
          p.classList.toggle('oculta', !ok);
          if (ok) n++;
        });
        s.hidden = n === 0;
        total += n;
      });
      vacio.hidden = total > 0;
      vacio.querySelector('span').textContent = texto;
      estado.textContent = palabras.length
        ? `${total} resultado${total === 1 ? '' : 's'} para «${texto}»`
        : categoria === 'todo' ? '' : `${total} producto${total === 1 ? "" : "s"} en esta categoría`;
    };

    const subirAlCatalogo = () => {
      const arriba = catalogo.getBoundingClientRect().top + scrollY - 40;
      if (Math.abs(scrollY - arriba) > 40) scrollTo({ top: arriba, behavior: sinAnimar ? 'auto' : 'smooth' });
    };

    const elegir = (cat, desplazar = true) => {
      if (!botones.some((b) => b.dataset.cat === cat)) cat = 'todo';
      categoria = cat;
      botones.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
      const activo = botones.find((b) => b.dataset.cat === cat);
      const fila = activo.parentElement;
      fila.scrollTo({ left: activo.offsetLeft - (fila.clientWidth - activo.offsetWidth) / 2, behavior: sinAnimar ? 'auto' : 'smooth' });
      animarCambio(aplicar);
      history.replaceState(null, '', cat === 'todo' ? location.pathname + location.search : `#${cat}`);
      if (desplazar) subirAlCatalogo();
    };

    botones.forEach((b) => b.addEventListener('click', () => elegir(b.dataset.cat)));
    // Tipos dentro de cada categoría (Automóvil, Camioneta, Moto…)
    secciones.forEach((s) => s.querySelectorAll('.cat-tipos button').forEach((b, _, todos) => b.addEventListener('click', () => {
      s.dataset.tipoActivo = b.dataset.tipo;
      todos.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      animarCambio(aplicar);
    })));
    let espera;
    buscador.addEventListener('input', () => {
      clearTimeout(espera);
      espera = setTimeout(() => animarCambio(aplicar), 150);
    });
    buscador.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); buscador.blur(); subirAlCatalogo(); }
      if (e.key === 'Escape' && buscador.value) { buscador.value = ''; animarCambio(aplicar); }
    });

    // Enlaces a una categoría: trabajos.html#mascotas (desde el mosaico, la portada o Servicios)
    const desdeEnlace = () => {
      const c = decodeURIComponent(location.hash.slice(1));
      if (botones.some((b) => b.dataset.cat === c)) elegir(c);
    };
    document.querySelectorAll('.cat-tile').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      elegir(new URL(a.href).hash.slice(1));
    }));
    addEventListener('hashchange', desdeEnlace);
    if (location.hash) requestAnimationFrame(desdeEnlace);
    const pedido = new URLSearchParams(location.search).get('buscar');
    if (pedido) { buscador.value = pedido.slice(0, 60); aplicar(); setTimeout(subirAlCatalogo, 400); }

    // Profundidad: la foto se mueve un poco siguiendo al mouse
    if (matchMedia('(hover: hover)').matches && !sinAnimar) {
      piezas.forEach((p) => {
        const foto = p.querySelector('.pieza-foto');
        const img = foto.querySelector('img');
        foto.addEventListener('pointermove', (e) => {
          const r = foto.getBoundingClientRect();
          img.style.setProperty('--px', `${((e.clientX - r.left) / r.width - .5) * -14}px`);
          img.style.setProperty('--py', `${((e.clientY - r.top) / r.height - .5) * -14}px`);
        });
        foto.addEventListener('pointerleave', () => { img.style.removeProperty('--px'); img.style.removeProperty('--py'); });
      });
    }

    // Visor: imagen grande, descripción, flechas, teclado y deslizar con el dedo
    const visor = document.querySelector('.visor');
    if (visor) {
      const img = visor.querySelector('.visor-imagen img');
      const titulo = visor.querySelector('figcaption h3');
      const texto = visor.querySelector('figcaption p');
      const cuenta = visor.querySelector('.visor-cuenta');
      const pedir = visor.querySelector('.visor-pedir');
      const tamanos = visor.querySelector('.visor-tamanos');
      let lista = [];
      let actual = 0;
      let ultimoFoco = null;
      const grande = (p) => p.querySelector('.pieza-foto').dataset.grande;
      const rellenar = (p) => {
        img.src = grande(p);
        img.alt = p.querySelector('img').alt;
        titulo.textContent = p.querySelector('h3').textContent;
        texto.textContent = p.querySelector('.pieza-info p').textContent;
        pedir.href = p.querySelector('.pieza-pedir').href;
        tamanos.innerHTML = p.querySelector('.pieza-tamanos').innerHTML;
        const cat = p.closest('.cat-seccion').querySelector('h2').firstChild.textContent.trim();
        cuenta.textContent = `${cat} · ${p.querySelector('.pieza-tipo').textContent} · ${actual + 1} de ${lista.length}`;
        [1, -1].forEach((d) => { new Image().src = grande(lista[(actual + d + lista.length) % lista.length]); });
      };
      const mostrar = (i, dir = 0) => {
        actual = (i + lista.length) % lista.length;
        const p = lista[actual];
        if (!dir || sinAnimar) { rellenar(p); return; }
        const salida = img.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 40}px)` }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
        salida.finished.then(async () => {
          rellenar(p);
          try { await img.decode(); } catch { /* sigue igual */ }
          salida.cancel();
          img.animate([{ opacity: 0, transform: `translateX(${dir * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
        });
      };
      const abrir = (p) => {
        lista = piezas.filter(visible);
        ultimoFoco = document.activeElement;
        actual = lista.indexOf(p);
        rellenar(p);
        visor.classList.add('abierto');
        raiz.classList.add('visor-abierto');
        visor.querySelector('.cerrar').focus({ preventScroll: true });
      };
      const cerrar = () => {
        visor.classList.remove('abierto');
        raiz.classList.remove('visor-abierto');
        ultimoFoco?.focus({ preventScroll: true });
      };
      piezas.forEach((p) => p.querySelector('.pieza-foto').addEventListener('click', () => abrir(p)));
      visor.querySelector('.cerrar').addEventListener('click', cerrar);
      visor.querySelector('.ant').addEventListener('click', () => mostrar(actual - 1, -1));
      visor.querySelector('.sig').addEventListener('click', () => mostrar(actual + 1, 1));
      visor.addEventListener('click', (e) => { if (e.target === visor) cerrar(); });
      document.addEventListener('keydown', (e) => {
        if (!visor.classList.contains('abierto')) return;
        if (e.key === 'Escape') cerrar();
        if (e.key === 'ArrowLeft') mostrar(actual - 1, -1);
        if (e.key === 'ArrowRight') mostrar(actual + 1, 1);
        if (e.key === 'Tab') { // el foco no sale del visor
          const f = [...visor.querySelectorAll('button, a[href]')];
          const i = f.indexOf(document.activeElement);
          e.preventDefault();
          f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        }
      });
      let inicioX = null;
      const zona = visor.querySelector('.visor-imagen');
      zona.addEventListener('pointerdown', (e) => { inicioX = e.clientX; });
      zona.addEventListener('pointerup', (e) => {
        if (inicioX === null) return;
        const dx = e.clientX - inicioX;
        inicioX = null;
        if (Math.abs(dx) > 45) mostrar(actual + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
      });
    }
  }

  // ---------- Copiar la huella del APK ----------
  document.querySelectorAll('[data-copiar]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(document.querySelector(b.dataset.copiar).textContent.trim());
        const antes = b.textContent; b.textContent = '¡Copiado!'; setTimeout(() => { b.textContent = antes; }, 1600);
      } catch { /* sin permiso de portapapeles */ }
    });
  });

  document.querySelectorAll('[data-anio]').forEach((e) => { e.textContent = new Date().getFullYear(); });
})();
