import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { shipToLines } from "./address-format";
import { orderTotalCents } from "./orders";
import type { PaymentMethods } from "./payment-methods";
import type { Order, OrderLine } from "./types";
import { formatInvoiceDate, formatMoney } from "./validate";

const INK = rgb(0.09, 0.1, 0.09);
const MUTED = rgb(0.35, 0.39, 0.36);
const LINE = rgb(0.8, 0.84, 0.81);
const BAND = rgb(0.94, 0.98, 0.96);
const ACCENT = rgb(0.1, 0.52, 0.26);

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 48;
const CONTENT_RIGHT = PAGE_WIDTH - MARGIN;
const PAGE_BOTTOM = 64;
// Room below the running header of a continuation page.
const FULL_PAGE = PAGE_HEIGHT - 48 - 22 - PAGE_BOTTOM;

function money(cents: number | null): string {
  return cents === null ? "-" : `$${formatMoney(cents)}`;
}

function lineName(line: OrderLine): string {
  return line.product_name?.trim() || "Untitled product";
}

function quantityLabel(line: OrderLine): string {
  const unit = line.unit?.trim();
  return unit ? `${line.quantity} ${unit}` : String(line.quantity);
}

// The built-in PDF fonts cover Western European characters only, and drawing any other
// character throws. Drop the accent where there is a plain letter, otherwise print "?".
const PLAIN_LETTERS: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i", Ħ: "H", ħ: "h", Ŧ: "T", ŧ: "t" };

function printable(text: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  const canPrint = (character: string) => supported.has(character.codePointAt(0)!);
  return Array.from(text.normalize("NFC"), (character) => {
    if (/\s/.test(character) || canPrint(character)) return character;
    const plain = PLAIN_LETTERS[character] ?? character.normalize("NFKD").replace(/\p{M}/gu, "");
    return plain !== "" && Array.from(plain).every(canPrint) ? plain : "?";
  }).join("");
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = printable(text, font).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";

  const pushChunked = (word: string) => {
    let chunk = "";
    for (const character of word) {
      const trial = chunk + character;
      if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
        chunk = trial;
      } else {
        if (chunk) lines.push(chunk);
        chunk = character;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
    } else {
      pushChunked(word);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRight(
  page: PDFPage,
  text: string,
  right: number,
  y: number,
  size: number,
  font: PDFFont,
  color = INK,
) {
  page.drawText(text, {
    x: right - font.widthOfTextAtSize(text, size),
    y,
    size,
    font,
    color,
  });
}

async function writeLines(order: Order, title: string, extra: string[]): Promise<Uint8Array> {
  const shipTo = order.ship_to ?? null;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = 740;

  const draw = (text: string, size: number, useBold = false, indent = 0) => {
    if (y < 56) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = 740;
    }
    page.drawText(printable(text.slice(0, 110), useBold ? bold : font), {
      x: MARGIN + indent,
      y,
      size,
      font: useBold ? bold : font,
      color: INK,
    });
    y -= size + 8;
  };

  draw(title, 18, true);
  draw(`Order ${order.id}`, 12, true);
  draw(`Company: ${order.company}`, 11);
  draw(`Contact: ${order.contact_name}`, 11);
  if (order.contact_email) draw(`Email: ${order.contact_email}`, 11);
  if (order.contact_phone) draw(`Phone: ${order.contact_phone}`, 11);
  draw(`Submitted: ${formatInvoiceDate(order.created_at)}`, 11);
  if (shipTo) {
    draw("Ship to:", 11, true);
    for (const text of shipToLines(shipTo).flatMap((value) => wrapText(value, font, 11, CONTENT_RIGHT - MARGIN - 20))) {
      draw(`    ${text}`, 11);
    }
    if (shipTo.delivery_notes) {
      for (const text of wrapText(`Delivery notes: ${shipTo.delivery_notes}`, font, 11, CONTENT_RIGHT - MARGIN)) draw(text, 11);
    }
  }
  if (order.notes) draw(`Notes: ${order.notes}`, 11);
  y -= 8;
  for (const line of extra) draw(line, 11);
  y -= 6;
  draw("Items", 13, true);
  if (order.lines.length === 0) {
    draw("No line items.", 11);
  }
  for (const line of order.lines) {
    const price = formatMoney(line.unit_price_cents);
    const unit = line.unit?.trim() ? ` ${line.unit.trim()}` : "";
    const priceText = price === "" ? "price blank" : `$${price}`;
    const sku = line.sku?.trim() ? `SKU ${line.sku.trim()}` : "";
    const label = [lineName(line), sku].filter(Boolean).join(" · ");
    draw(`${line.quantity}${unit}  ${label}  ${priceText}`, 11);
    const batches = line.batches.map(
      (batch) =>
        `Batch ${batch.batch_number}  ·  Lid/crimp: ${batch.lid_crimp_color ?? "color not set"}  ·  Qty ${batch.quantity}`,
    );
    for (const text of batches.length > 0 ? batches : ["Batch: not recorded"]) {
      for (const part of wrapText(text, font, 10, CONTENT_RIGHT - MARGIN - 18)) draw(part, 10, false, 18);
    }
  }
  const total = orderTotalCents(order);
  y -= 6;
  draw(total === null ? "Total: prices not set" : `Total: $${formatMoney(total)}`, 12, true);
  return pdf.save();
}

// A card is a stack of strips, each one line high, so a card taller than a page can be
// cut between any two of them. A strip without draw is blank space.
type Strip = { height: number; draw?: (page: PDFPage, x: number, baseline: number) => void };
type Fonts = { font: PDFFont; bold: PDFFont };

const CARD_PADDING = 12;
const STRIP = 13;

function cardHeight(strips: Strip[]): number {
  return strips.reduce((sum, strip) => sum + strip.height, 0) + CARD_PADDING * 2;
}

function drawCard(page: PDFPage, strips: Strip[], x: number, top: number, width: number, height: number) {
  page.drawRectangle({ x, y: top - height, width, height, borderColor: LINE, borderWidth: 0.8 });
  let y = top - CARD_PADDING;
  for (const strip of strips) {
    strip.draw?.(page, x + CARD_PADDING, y - 10);
    y -= strip.height;
  }
}

function textStrips(text: string, font: PDFFont, size: number, width: number, color = INK): Strip[] {
  return wrapText(text, font, size, width).map((line) => ({
    height: STRIP,
    draw: (page, x, baseline) => page.drawText(line, { x, y: baseline, size, font, color }),
  }));
}

function wireStrips(wire: NonNullable<PaymentMethods["wire"]>, width: number, { font, bold }: Fonts): Strip[] {
  const inner = width - CARD_PADDING * 2;
  const labelWidth = 92;
  const strips: Strip[] = [...textStrips(wire.title, bold, 11, inner), { height: 6 }];
  wire.rows.forEach((row, index) => {
    if (index > 0) strips.push({ height: 5 });
    const labels = wrapText(row.label, font, 9, labelWidth - 8);
    const values = row.value.split("\n").flatMap((part) => wrapText(part, bold, 9.5, inner - labelWidth));
    for (let line = 0; line < Math.max(labels.length, values.length); line += 1) {
      strips.push({
        height: STRIP,
        draw: (page, x, baseline) => {
          if (labels[line]) page.drawText(labels[line], { x, y: baseline, size: 9, font, color: MUTED });
          if (values[line]) {
            page.drawText(values[line], { x: x + labelWidth, y: baseline, size: 9.5, font: bold, color: INK });
          }
        },
      });
    }
  });
  return strips;
}

function cryptoStrips(crypto: PaymentMethods["crypto"], width: number, { font, bold }: Fonts): Strip[] {
  const inner = width - CARD_PADDING * 2;
  const strips: Strip[] = [
    ...textStrips(crypto.title, bold, 11, inner),
    { height: 6 },
    ...textStrips(crypto.currencies.join("  ·  "), bold, 9.5, inner),
    { height: 3 },
    ...textStrips(crypto.walletNote, font, 9.5, inner),
  ];
  if (crypto.savings) {
    const { rows, note } = crypto.savings;
    strips.push({
      height: 14,
      draw: (page, x, baseline) =>
        page.drawLine({
          start: { x, y: baseline + 3 },
          end: { x: x + inner, y: baseline + 3 },
          thickness: 0.6,
          color: LINE,
        }),
    });
    rows.forEach((row, index) => {
      const rowFont = index === rows.length - 1 ? bold : font;
      strips.push({
        height: STRIP + 2,
        draw: (page, x, baseline) => {
          page.drawText(row.label, { x, y: baseline, size: 10, font: rowFont, color: INK });
          drawRight(page, row.amount, x + inner, baseline, 10, rowFont);
        },
      });
    });
    strips.push({ height: 4 }, ...textStrips(note, font, 9, inner, MUTED));
  }
  return strips;
}

export async function invoicePdf(order: Order, paymentMethods: PaymentMethods): Promise<Uint8Array> {
  const shipTo = order.ship_to ?? null;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logoBytes = await readFile(path.join(process.cwd(), "public", "orbitrex-peptides.png"));
  const logo = await pdf.embedPng(logoBytes);
  const logoWidth = 168;
  const logoHeight = (logo.height / logo.width) * logoWidth;

  const columns = {
    item: MARGIN,
    itemWidth: 214,
    sku: 274,
    qtyRight: 392,
    priceRight: 478,
    amountRight: CONTENT_RIGHT,
  };

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - 42;

  const newPage = (withTableHeader: boolean) => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - 48;
    page.drawText(`Invoice  ·  Order ${order.id}`, {
      x: MARGIN,
      y,
      size: 10,
      font: bold,
      color: MUTED,
    });
    y -= 22;
    if (withTableHeader) drawTableHeader();
  };

  const ensure = (needed: number, withTableHeader = false) => {
    if (y - needed < PAGE_BOTTOM) newPage(withTableHeader);
  };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 8,
      width: CONTENT_RIGHT - MARGIN,
      height: 22,
      color: BAND,
    });
    const headerY = y - 2;
    page.drawText("Item", { x: columns.item + 6, y: headerY, size: 9, font: bold, color: MUTED });
    page.drawText("SKU", { x: columns.sku, y: headerY, size: 9, font: bold, color: MUTED });
    drawRight(page, "Qty", columns.qtyRight, headerY, 9, bold, MUTED);
    drawRight(page, "Unit price", columns.priceRight, headerY, 9, bold, MUTED);
    drawRight(page, "Amount", columns.amountRight - 6, headerY, 9, bold, MUTED);
    y -= 28;
  };

  page.drawImage(logo, {
    x: MARGIN,
    y: y - logoHeight,
    width: logoWidth,
    height: logoHeight,
  });
  drawRight(page, "INVOICE", CONTENT_RIGHT, y - 8, 11, bold, ACCENT);
  drawRight(page, `Order ${order.id}`, CONTENT_RIGHT, y - 28, 18, bold);
  drawRight(page, formatInvoiceDate(order.created_at), CONTENT_RIGHT, y - 46, 10, font, MUTED);
  y -= Math.max(logoHeight, 52) + 18;

  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: CONTENT_RIGHT, y },
    thickness: 1,
    color: LINE,
  });
  y -= 24;

  page.drawText("BILL TO", { x: MARGIN, y, size: 9, font: bold, color: MUTED });
  page.drawText("ORDER DETAILS", { x: 340, y, size: 9, font: bold, color: MUTED });
  y -= 16;
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  page.drawText(`Items ordered: ${itemCount}`, { x: 340, y, size: 11, font, color: INK });
  page.drawText(`Lines: ${order.lines.length}`, { x: 340, y: y - 15, size: 11, font, color: INK });
  const billToWidth = 340 - MARGIN - 20;
  const billTo: { text: string; size: number; font: PDFFont; color?: typeof INK }[] = [
    ...wrapText(order.company, bold, 12, billToWidth).map((text) => ({ text, size: 12, font: bold })),
    ...[order.contact_name, order.contact_email, order.contact_phone]
      .filter((value): value is string => Boolean(value))
      .flatMap((value) => wrapText(value, font, 11, billToWidth))
      .map((text) => ({ text, size: 11, font })),
  ];
  if (shipTo) {
    billTo.push({ text: "", size: 11, font }, { text: "SHIP TO", size: 9, font: bold, color: MUTED });
    billTo.push(...shipToLines(shipTo).flatMap((value) => wrapText(value, font, 11, billToWidth)).map((text) => ({ text, size: 11, font })));
    if (shipTo.delivery_notes) {
      billTo.push(...wrapText(`Delivery notes: ${shipTo.delivery_notes}`, font, 9.5, billToWidth).map((text) => ({ text, size: 9.5, font })));
    }
  }
  for (const entry of billTo) {
    page.drawText(entry.text, { x: MARGIN, y, size: entry.size, font: entry.font, color: entry.color ?? INK });
    y -= 15;
  }
  y -= 12;

  drawTableHeader();

  if (order.lines.length === 0) {
    page.drawText("No line items.", { x: columns.item + 6, y, size: 11, font, color: MUTED });
    y -= 22;
  }

  for (const line of order.lines) {
    const nameLines = wrapText(lineName(line), font, 10, columns.itemWidth - 12);
    const rowHeight = Math.max(22, nameLines.length * 13 + 10);
    ensure(rowHeight + 8, true);
    const top = y;
    nameLines.forEach((text, index) => {
      page.drawText(text, {
        x: columns.item + 6,
        y: top - index * 13,
        size: 10,
        font,
        color: INK,
      });
    });
    const sku = printable(line.sku?.trim() || "-", font);
    page.drawText(sku, { x: columns.sku, y: top, size: 10, font, color: MUTED });
    drawRight(page, quantityLabel(line), columns.qtyRight, top, 10, font);
    drawRight(page, money(line.unit_price_cents), columns.priceRight, top, 10, font);
    const lineTotal = line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity;
    drawRight(page, money(lineTotal), columns.amountRight - 6, top, 10, font);
    y = top - rowHeight + 8;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: CONTENT_RIGHT, y },
      thickness: 0.6,
      color: LINE,
    });
    y -= 16;
  }

  const total = orderTotalCents(order);
  ensure(56);
  y -= 8;
  page.drawRectangle({
    x: 340,
    y: y - 28,
    width: CONTENT_RIGHT - 340,
    height: 40,
    color: BAND,
  });
  page.drawText("Total", { x: 352, y: y - 12, size: 11, font: bold, color: MUTED });
  drawRight(
    page,
    total === null ? "Prices not set" : `$${formatMoney(total)}`,
    CONTENT_RIGHT - 12,
    y - 14,
    14,
    bold,
  );
  y -= 52;

  const drawHeading = (text: string) => {
    page.drawText(text.toUpperCase(), { x: MARGIN, y, size: 9, font: bold, color: MUTED });
    y -= 16;
  };

  const drawBlock = (heading: string, body: string) => {
    const lines = body.split(/\n/).flatMap((part) => wrapText(part, font, 10, CONTENT_RIGHT - MARGIN));
    const height = 16 + lines.length * 13;
    // Text longer than a page has to split, so only keep its first lines with the heading.
    ensure(height <= FULL_PAGE ? height : 16 + 4 * 13);
    drawHeading(heading);
    for (const text of lines) {
      ensure(13);
      page.drawText(text, { x: MARGIN, y, size: 10, font, color: INK });
      y -= 13;
    }
    y -= 14;
  };

  const drawPaymentMethods = () => {
    const contentWidth = CONTENT_RIGHT - MARGIN;
    const gap = 14;
    const halfWidth = (contentWidth - gap) / 2;
    const fonts = { font, bold };
    const wireCard = (width: number) => (paymentMethods.wire ? wireStrips(paymentMethods.wire, width, fonts) : []);
    const crypto = cryptoStrips(paymentMethods.crypto, halfWidth, fonts);
    const wire = wireCard(halfWidth);
    const height = Math.max(cardHeight(wire), cardHeight(crypto));

    if (16 + height <= FULL_PAGE) {
      ensure(16 + height);
      drawHeading(paymentMethods.title);
      y += 6;
      if (wire.length > 0) drawCard(page, wire, MARGIN, y, halfWidth, height);
      drawCard(page, crypto, wire.length > 0 ? MARGIN + halfWidth + gap : MARGIN, y, halfWidth, height);
      y -= height + 26;
      return;
    }

    // The wire details are taller than a page, so they take the full width and continue
    // in a new card on each page.
    let rest = wireCard(contentWidth);
    ensure(16 + Math.min(cardHeight(rest), FULL_PAGE / 2));
    drawHeading(paymentMethods.title);
    y += 6;
    while (rest.length > 0) {
      let count = rest.length;
      while (count > 1 && cardHeight(rest.slice(0, count)) > y - PAGE_BOTTOM) count -= 1;
      const part = rest.slice(0, count);
      drawCard(page, part, MARGIN, y, contentWidth, cardHeight(part));
      y -= cardHeight(part) + gap;
      rest = rest.slice(count);
      while (rest.length > 0 && !rest[0].draw) rest.shift();
      if (rest.length > 0) newPage(false);
    }
    ensure(cardHeight(crypto));
    drawCard(page, crypto, MARGIN, y, halfWidth, cardHeight(crypto));
    y -= cardHeight(crypto) + 26;
  };

  drawPaymentMethods();
  if (paymentMethods.additional) drawBlock(paymentMethods.additional.title, paymentMethods.additional.text);
  if (order.notes?.trim()) drawBlock("Notes", order.notes.trim());

  const pages = pdf.getPages();
  pages.forEach((entry, index) => {
    entry.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: MARGIN,
      y: 32,
      size: 9,
      font,
      color: MUTED,
    });
  });

  return pdf.save();
}

export async function fulfillmentPdf(order: Order): Promise<Uint8Array> {
  return writeLines(order, "Fulfillment form", [
    "Picker: ____________________    Packer: ____________________",
    "Ship date: _________________    Tracking: ___________________",
    "Packed qty and notes can be written beside each item.",
  ]);
}
