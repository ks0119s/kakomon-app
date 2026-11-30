// PDF.js による PDF 表示（スマホでも全ページ表示・拡大縮小）
const MAX_PIXELS = 12e6; // iOS のキャンバス上限対策

export class PdfViewer {
  constructor(el) {
    this.el = el;
    this.zoom = 1;
    this.io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && this.enqueue(e.target)), {
      root: null, rootMargin: '300px 0px',
    });
    this.queue = []; this.running = 0;
    this.onResize = () => { clearTimeout(this.rt); this.rt = setTimeout(() => this.layout(), 200); };
    window.addEventListener('resize', this.onResize);
  }

  async open(bytes) {
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.js', import.meta.url).href;
    this.doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    const first = await this.doc.getPage(1);
    this.ratio = first.getViewport({ scale: 1 }).height / first.getViewport({ scale: 1 }).width;
    this.el.innerHTML = '';
    this.pages = [];
    for (let n = 1; n <= this.doc.numPages; n++) {
      const w = document.createElement('div');
      w.className = 'pdf-page';
      w.dataset.n = n;
      w.dataset.ratio = this.ratio;
      w.innerHTML = `<span class="pdf-no">${n} / ${this.doc.numPages}</span>`;
      this.el.appendChild(w);
      this.pages.push(w);
    }
    this.layout();
    return this.doc.numPages;
  }

  width() { return Math.max(200, (this.el.clientWidth || window.innerWidth) * this.zoom); }

  layout() {
    if (!this.pages) return;
    const w = this.width();
    for (const p of this.pages) {
      p.style.width = w + 'px';
      p.style.height = Math.round(w * +p.dataset.ratio) + 'px';
      p.dataset.drawn = '';
      this.io.unobserve(p);
      this.io.observe(p);
    }
  }

  setZoom(z) {
    this.zoom = Math.min(4, Math.max(0.5, z));
    this.layout();
    return this.zoom;
  }

  // 一度に描くのは2ページまで（iPad で固まらないように）。見えている順に描く
  enqueue(p) {
    if (!this.queue.includes(p)) this.queue.push(p);
    this.pump();
  }

  pump() {
    while (this.running < 2 && this.queue.length) {
      const p = this.queue.shift();
      if (!p.isConnected) continue;
      this.running++;
      this.draw(p).finally(() => { this.running--; this.pump(); });
    }
  }

  async draw(p) {
    const w = this.width();
    const key = String(Math.round(w));
    if (p.dataset.drawn === key || p.dataset.busy === key) return;
    p.dataset.busy = key;
    try {
      const page = await this.doc.getPage(+p.dataset.n);
      const vp1 = page.getViewport({ scale: 1 });
      const ratio = vp1.height / vp1.width;
      p.dataset.ratio = ratio;
      p.style.height = Math.round(w * ratio) + 'px';
      let dpr = window.devicePixelRatio || 1;
      const px = w * dpr * w * ratio * dpr;
      if (px > MAX_PIXELS) dpr *= Math.sqrt(MAX_PIXELS / px);
      const vp = page.getViewport({ scale: (w / vp1.width) * dpr });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      if (String(Math.round(this.width())) !== key) return; // 描画中にズームが変わった
      p.querySelector('canvas')?.remove();
      p.prepend(c);
      p.dataset.drawn = key;
    } catch (e) {
      console.warn('page render failed', e);
    } finally {
      if (p.dataset.busy === key) p.dataset.busy = '';
    }
  }

  destroy() {
    this.queue = [];
    this.io.disconnect();
    window.removeEventListener('resize', this.onResize);
    this.doc?.destroy();
  }
}
