/* ==========================================================
   صبرة تك — مولّد تقرير PDF للاختبار
   يرسم التقرير على Canvas (تشكيل عربي سليم من محرك المتصفح)
   ثم يجمع الصفحات في ملف PDF بمقاس A4 عبر jsPDF.
   ========================================================== */
(function () {
  'use strict';
  var PW = 1240, PH = 1754, M = 64, CW = PW - 2 * M;   // A4 @150dpi
  var RIGHT = PW - M, BOTTOM = PH - 90;
  var C = {
    ink: '#1d2b3a', dark: '#0b2942', primary: '#0a5c8a', pdark: '#073e5e', muted: '#6b7c93',
    line: '#c9d6e3', soft: '#eef4f9', ok: '#1fa15a', okBg: '#e5f6ec', okInk: '#0f6b39',
    warn: '#e8770e', warnBg: '#fff1e3', warnInk: '#a24f00', amber: '#a86b00'
  };
  var FONT = "'Cairo', 'Tahoma', 'Arial', sans-serif";
  function f(size, weight) { return (weight || 400) + ' ' + size + 'px ' + FONT; }

  function wrap(ctx, text, font, maxW) {
    ctx.font = font;
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        var test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width <= maxW || !line) line = test;
        else { out.push(line); line = w; }
      });
      if (line) out.push(line);
    });
    return out;
  }
  function textAt(ctx, s, x, y, font, color, align) {
    ctx.font = font; ctx.fillStyle = color;
    ctx.direction = 'rtl'; ctx.textAlign = align || 'right'; ctx.textBaseline = 'top';
    ctx.fillText(s, x, y);
  }
  function rrect(ctx, x, y, w, h, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }

  /* model: { title, subtitle, info:[[k,v],...], boxes:[[label,value],...], decision, decisionSub,
              legend, sections:[{name, items:[{q, mark, open?, answer?, score?, opts:[{t, cls, tag}]}]}],
              note, signs:[...] , footer } */
  function build(model) {
    var pages = [], ctx, y;
    function newPage() {
      var cv = document.createElement('canvas'); cv.width = PW; cv.height = PH;
      ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
      pages.push(cv); y = M;
      if (pages.length > 1) {
        textAt(ctx, model.runHead, RIGHT, y, f(17, 700), C.pdark);
        y += 34; ctx.fillStyle = C.line; ctx.fillRect(M, y, CW, 2); y += 18;
      }
    }
    function ensure(h) { if (y + h > BOTTOM) newPage(); }
    newPage();

    /* Header */
    textAt(ctx, 'صبرة تك — Sabra Tek', RIGHT, y, f(36, 800), C.pdark);
    textAt(ctx, 'نتيجة الاختبار النظري', M, y + 2, f(28, 800), C.pdark, 'left');
    y += 54;
    textAt(ctx, 'دليل الاعتماد الفني الموحد — أكاديمية صبرة تك', RIGHT, y, f(19), C.muted);
    var sub = wrap(ctx, model.subtitle, f(18), CW * 0.5);
    sub.forEach(function (l, i) { textAt(ctx, l, M, y + i * 28, f(18), C.muted, 'left'); });
    y += Math.max(30, sub.length * 28) + 10;
    ctx.fillStyle = C.primary; ctx.fillRect(M, y, CW, 6); y += 24;

    /* Info table: 3 rows x (key,value,key,value) */
    var colW = [CW * 0.16, CW * 0.38, CW * 0.16, CW * 0.30], rowH = 48;
    model.info.forEach(function (row) {
      var x = RIGHT;
      row.forEach(function (cell, i) {
        var w = colW[i];
        ctx.fillStyle = i % 2 === 0 ? C.soft : '#fff'; ctx.fillRect(x - w, y, w, rowH);
        ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.strokeRect(x - w, y, w, rowH);
        var lines = wrap(ctx, cell, f(19, i % 2 === 0 ? 700 : 400), w - 24);
        textAt(ctx, lines[0] || '', x - 12, y + 9, f(19, i % 2 === 0 ? 700 : 400), C.ink);
        x -= w;
      });
      y += rowH;
    });
    y += 22;

    /* Score boxes */
    var gap = 18, bw = (CW - gap * 3) / 4, bh = 128, bx = RIGHT;
    model.boxes.forEach(function (b, i) {
      var w = i === 3 ? bw * 1.25 : bw * 0.9166;
      rrect(ctx, bx - w, y, w, bh, 14, i === 3 ? b[2] : '#fff', C.line, 2.5);
      textAt(ctx, b[0], bx - w / 2, y + 14, f(19), C.muted, 'center');
      if (i === 3) {
        var dl = wrap(ctx, b[1], f(25, 800), w - 24);
        dl.forEach(function (l, k) { textAt(ctx, l, bx - w / 2, y + 48 + k * 34, f(25, 800), b[3], 'center'); });
        if (model.decisionSub) textAt(ctx, model.decisionSub, bx - w / 2, y + 52 + dl.length * 34, f(17), C.ink, 'center');
      } else {
        textAt(ctx, b[1], bx - w / 2, y + 48, f(40, 800), C.dark, 'center');
      }
      bx -= w + gap;
    });
    y += bh + 20;
    textAt(ctx, model.legend, RIGHT, y, f(17), C.muted);
    y += 36;

    /* Questions */
    model.sections.forEach(function (sec) {
      ensure(54 + 120);
      rrect(ctx, M, y, CW, 44, 8, C.soft);
      textAt(ctx, sec.name, RIGHT - 14, y + 6, f(20, 800), C.pdark);
      y += 56;
      sec.items.forEach(function (it) {
        var qFont = f(20, 700), oFont = f(18), oFontB = f(18, 700);
        var qLines = wrap(ctx, it.q, qFont, CW - 10);
        var blocks = [];
        var h = qLines.length * 32 + 6;
        if (it.open) {
          var aLines = wrap(ctx, it.answer || '—', oFont, CW - 32);
          blocks.push({ open: true, lines: aLines, h: aLines.length * 29 + 18 });
          h += aLines.length * 29 + 26;
        } else {
          it.opts.forEach(function (o) {
            var lines = wrap(ctx, o.t + (o.tag ? '  — ' + o.tag : ''), o.cls ? oFontB : oFont, CW - 40);
            var bh2 = lines.length * 28 + 12;
            blocks.push({ o: o, lines: lines, h: bh2 });
            h += bh2 + 6;
          });
        }
        h += 18;
        ensure(h);
        qLines.forEach(function (l, i) {
          textAt(ctx, l, RIGHT, y + i * 32, qFont, it.markColor ? C.dark : C.dark);
        });
        y += qLines.length * 32 + 6;
        blocks.forEach(function (b) {
          if (b.open) {
            rrect(ctx, M, y, CW, b.h, 8, C.soft);
            b.lines.forEach(function (l, i) { textAt(ctx, l, RIGHT - 16, y + 9 + i * 29, oFont, C.ink); });
            y += b.h + 8; return;
          }
          var cls = b.o.cls;
          if (cls) rrect(ctx, M, y, CW, b.h, 8, cls === 'correct' ? C.okBg : C.warnBg, cls === 'correct' ? C.ok : C.warn, 2);
          var col = cls === 'correct' ? C.okInk : cls === 'wrong' ? C.warnInk : C.ink;
          b.lines.forEach(function (l, i) { textAt(ctx, l, RIGHT - 16, y + 6 + i * 28, cls ? oFontB : oFont, col); });
          y += b.h + 6;
        });
        y += 8;
        ctx.fillStyle = C.soft; ctx.fillRect(M, y, CW, 2); y += 10;
      });
    });

    /* Note + signatures */
    var nLines = wrap(ctx, model.note, f(16), CW - 32);
    ensure(nLines.length * 26 + 30 + 170);
    y += 10;
    rrect(ctx, M, y, CW, nLines.length * 26 + 22, 10, null, C.line, 2);
    nLines.forEach(function (l, i) { textAt(ctx, l, RIGHT - 16, y + 11 + i * 26, f(16), C.muted); });
    y += nLines.length * 26 + 22 + 80;
    var sw = (CW - 2 * 40) / 3;
    model.signs.forEach(function (s, i) {
      var x = RIGHT - i * (sw + 40);
      ctx.fillStyle = '#333'; ctx.fillRect(x - sw, y, sw, 2);
      textAt(ctx, s, x - sw / 2, y + 10, f(19, 700), C.ink, 'center');
    });

    /* Footers */
    pages.forEach(function (cv, i) {
      var c2 = cv.getContext('2d');
      c2.fillStyle = C.line; c2.fillRect(M, PH - 66, CW, 2);
      textAt(c2, model.footer, RIGHT, PH - 56, f(15), C.muted);
      textAt(c2, 'صفحة ' + ar(i + 1) + ' من ' + ar(pages.length), M, PH - 56, f(15), C.muted, 'left');
    });

    var JsPDF = window.jspdf && window.jspdf.jsPDF;
    var pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    pages.forEach(function (cv, i) {
      if (i) pdf.addPage();
      pdf.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    });
    return pdf.output('blob');
  }
  function ar(n) { return String(n).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }

  window.SabraPDF = {
    available: function () { return !!(window.jspdf && window.jspdf.jsPDF); },
    build: function (model) {
      var ready = document.fonts && document.fonts.load
        ? Promise.all([document.fonts.load(f(20, 400)), document.fonts.load(f(20, 700)), document.fonts.load(f(20, 800))]).catch(function () {})
        : Promise.resolve();
      return ready.then(function () { return build(model); });
    }
  };
})();
