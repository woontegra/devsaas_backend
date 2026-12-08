/**
 * Rapor bloklarını UYAP Doküman Editörü biçimine (.udf) çevirir.
 *
 * UDF = içinde tek bir content.xml bulunan ZIP arşivi (format_id 1.8).
 * Bütün metin tek bir CDATA havuzunda durur; her paragraf "\n" ile biter ve
 * biçim parçaları (content) bu havuza karakter tabanlı startOffset/length ile bağlanır.
 * Tablo hücreleri de aynı havuza işaret eden paragraflar içerir.
 */
import type { ReportBlock, TableBlock } from "../trafficDeath/trafficDeathReportLayout.js";

const FONT = "Times New Roman";
/** Kullanılabilir metin genişliği (A4 595 pt − kenar boşlukları), tam sayı olmalı */
const CONTENT_WIDTH = 510;

type Align = 0 | 1 | 2 | 3; // sol, orta, sağ, iki yana

interface Run {
  text: string;
  bold?: boolean;
  size?: number;
}

class UdfBuilder {
  private pool = "";
  private xml: string[] = [];

  /** Paragrafı havuza ekler ve XML'ini döndürür (yazmaz). */
  paragraphXml(runs: Run[], opts: { align?: Align; spaceAbove?: number; spaceBelow?: number } = {}): string {
    const parts: string[] = [];
    const list = runs.length > 0 ? runs : [{ text: "" }];
    list.forEach((r, i) => {
      const isLast = i === list.length - 1;
      // Boş paragraf için sıfır genişlikli boşluk kullanılır.
      const text = (r.text === "" && list.length === 1 ? "​" : r.text).replace(/\r?\n/g, " ") + (isLast ? "\n" : "");
      const start = [...this.pool].length;
      this.pool += text;
      const len = [...text].length;
      const attrs = [
        `family="${FONT}"`,
        `size="${r.size ?? 12}"`,
        r.bold ? `bold="true"` : "",
        `startOffset="${start}"`,
        `length="${len}"`,
      ]
        .filter(Boolean)
        .join(" ");
      parts.push(`<content ${attrs} />`);
    });
    const pAttrs = [
      `Alignment="${opts.align ?? 0}"`,
      `LeftIndent="0.0"`,
      `RightIndent="0.0"`,
      opts.spaceAbove ? `SpaceAbove="${opts.spaceAbove.toFixed(1)}"` : "",
      opts.spaceBelow ? `SpaceBelow="${opts.spaceBelow.toFixed(1)}"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `<paragraph ${pAttrs}>${parts.join("")}</paragraph>`;
  }

  paragraph(runs: Run[], opts: { align?: Align; spaceAbove?: number; spaceBelow?: number } = {}) {
    this.xml.push(this.paragraphXml(runs, opts));
  }

  table(block: TableBlock) {
    const { grid, alignRightFrom, weights } = block;
    const cols = grid.columns.length;
    const textSize = block.keepTogether ? 8 : 10;
    const totalW = weights.reduce((a, b) => a + b, 0) || cols;
    const spans = weights.map((w) => Math.max(30, Math.round((w / totalW) * CONTENT_WIDTH)));
    const rowXml = (cells: string[], header: boolean, bold: boolean) => {
      const cellsXml = cells
        .map((c, i) => {
          const align: Align = header ? 1 : i >= alignRightFrom ? 2 : 0;
          const p = this.paragraphXml([{ text: c, bold, size: textSize }], { align });
          return `<cell align="vcenter"${
            header ? ` fillColor="${0xffe8eef5 | 0}"` : ""
          }>${p}</cell>`;
        })
        .join("");
      return `<row rowName="row" rowType="${header ? "headerRow" : "dataRow"}">${cellsXml}</row>`;
    };
    const rows: string[] = [rowXml(grid.columns, true, true)];
    for (const r of grid.rows) rows.push(rowXml(r, false, false));
    for (const r of grid.footer ?? []) rows.push(rowXml(r, false, true));
    this.xml.push(`<table tableName="Tablo" columnCount="${cols}" columnSpans="${spans.join(",")}" border="borderCell">${rows.join("")}</table>`);
    // Tablodan sonra küçük bir boşluk
    this.paragraph([{ text: "" }], { spaceBelow: 2 });
  }

  build(): string {
    const content = this.pool.replace(/]]>/g, "]] >");
    return [
      `<?xml version="1.0" encoding="UTF-8" ?>`,
      `<template format_id="1.8">`,
      `<content><![CDATA[${content}]]></content>`,
      `<properties><pageFormat mediaSizeName="1" leftMargin="42.52" rightMargin="42.52" topMargin="42.52" bottomMargin="42.52" paperOrientation="1" headerFOffset="20.0" footerFOffset="20.0" /></properties>`,
      `<elements resolver="hvl-default">${this.xml.join("")}</elements>`,
      `<styles><style name="default" description="Geçerli" family="Dialog" size="12" bold="false" italic="false" foreground="-13421773" FONT_ATTRIBUTE_KEY="javax.swing.plaf.FontUIResource[family=Dialog,name=Dialog,style=plain,size=12]" /><style name="hvl-default" family="Times New Roman" size="12" description="Gövde" /></styles>`,
      `</template>`,
    ].join("\n");
  }
}

function renderBlock(b: UdfBuilder, block: ReportBlock): void {
  switch (block.kind) {
    case "title":
      block.lines.forEach((line, i) =>
        b.paragraph([{ text: line, bold: true, size: 14 }], { align: 1, spaceBelow: i === block.lines.length - 1 ? 12 : 0 })
      );
      return;
    case "heading":
      b.paragraph([{ text: block.text, bold: true, size: 12 }], { spaceAbove: 12, spaceBelow: 6 });
      return;
    case "subheading":
      b.paragraph([{ text: block.text, bold: true, size: 12 }], { spaceAbove: 6, spaceBelow: 3 });
      return;
    case "caption":
      b.paragraph([{ text: block.text, size: 10 }]);
      return;
    case "paragraph":
      if (block.note) {
        b.paragraph([{ text: block.text, size: 9 }], { align: 3, spaceAbove: 6, spaceBelow: 3 });
        return;
      }
      b.paragraph([{ text: block.text, bold: block.bold }], { align: 3, spaceBelow: 3 });
      return;
    case "kv":
      for (const [k, v] of block.rows) b.paragraph([{ text: `${k}: `, bold: true }, { text: v }]);
      b.paragraph([{ text: "" }]);
      return;
    case "table":
      b.table(block);
      return;
    case "group":
      for (const inner of block.blocks) renderBlock(b, inner);
      return;
    case "signature":
      for (const line of block.lines) b.paragraph([{ text: line }], { align: 2 });
      return;
  }
}

/* ---------- Basit ZIP yazıcı (sıkıştırmasız, tek dosya) ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipSingleFile(name: string, data: Buffer): Buffer {
  const nameBuf = Buffer.from(name, "utf8");
  const crc = crc32(data);
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // sürüm
  local.writeUInt16LE(0x0800, 6); // UTF-8 dosya adı
  local.writeUInt16LE(0, 8); // sıkıştırma yok
  local.writeUInt16LE(dosTime, 10);
  local.writeUInt16LE(dosDate, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(dosTime, 12);
  central.writeUInt16LE(dosDate, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0, 38);
  central.writeUInt32LE(0, 42); // yerel başlık konumu

  const localPart = Buffer.concat([local, nameBuf, data]);
  const centralPart = Buffer.concat([central, nameBuf]);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralPart.length, 12);
  end.writeUInt32LE(localPart.length, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([localPart, centralPart, end]);
}

/** Rapor bloklarını .udf dosyasına çevirir. */
export function renderReportBlocksToUdf(blocks: ReportBlock[]): Buffer {
  const b = new UdfBuilder();
  for (const block of blocks) renderBlock(b, block);
  return zipSingleFile("content.xml", Buffer.from(b.build(), "utf8"));
}
