import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { orderTotalCents } from "./orders";
import type { Order } from "./types";
import { formatMoney } from "./validate";

function lineLabel(name: string | null, sku: string | null): string {
  const parts = [name?.trim() || "Untitled product", sku?.trim() ? `SKU ${sku.trim()}` : ""]
    .filter(Boolean);
  return parts.join(" · ");
}

async function writeLines(
  order: Order,
  title: string,
  extra: string[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([612, 792]);
  let y = 740;

  const draw = (text: string, size: number, useBold = false) => {
    if (y < 56) {
      page = pdf.addPage([612, 792]);
      y = 740;
    }
    page.drawText(text.slice(0, 110), {
      x: 48,
      y,
      size,
      font: useBold ? bold : font,
      color: rgb(0.12, 0.14, 0.16),
    });
    y -= size + 8;
  };

  draw(title, 18, true);
  draw(`Order ${order.id}`, 12, true);
  draw(`Company: ${order.company}`, 11);
  draw(`Contact: ${order.contact_name}`, 11);
  if (order.contact_email) draw(`Email: ${order.contact_email}`, 11);
  if (order.contact_phone) draw(`Phone: ${order.contact_phone}`, 11);
  draw(`Submitted: ${order.created_at}`, 11);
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
    draw(`${line.quantity}${unit}  ${lineLabel(line.product_name, line.sku)}  ${priceText}`, 11);
  }
  const total = orderTotalCents(order);
  y -= 6;
  draw(total === null ? "Total: prices not set" : `Total: $${formatMoney(total)}`, 12, true);
  return pdf.save();
}

export async function invoicePdf(order: Order): Promise<Uint8Array> {
  return writeLines(order, "Wholesale invoice", ["Bill to the company named above."]);
}

export async function fulfillmentPdf(order: Order): Promise<Uint8Array> {
  return writeLines(order, "Fulfillment form", [
    "Picker: ____________________    Packer: ____________________",
    "Ship date: _________________    Tracking: ___________________",
    "Packed qty and notes can be written beside each item.",
  ]);
}
