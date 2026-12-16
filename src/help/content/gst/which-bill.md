---
title: Which bill the till prints
summary: With a GSTIN the till prints a TAX INVOICE with CGST and SGST and their rates; on the composition scheme a BILL OF SUPPLY; with no GSTIN a plain receipt. A missing GSTIN never stops a sale.
for: Owners; good for everyone to know
minutes: 3
keywords: tax invoice bill of supply receipt gst gstin composition unregistered cgst sgst igst rate taxable value hsn invoice number rule 46
---

The till works out the kind of bill from the shop's GST details, which come from Inventory.

| The shop | The bill says | GST on it |
|---|---|---|
| Has a GSTIN, regular GST | **TAX INVOICE** | Each line's **GST 5%**, the **Taxable value**, then **CGST 2.5%** and **SGST 2.5%** (one pair per rate). |
| On the composition scheme | **BILL OF SUPPLY** | None, and the line *Composition taxable person, not eligible to collect tax on supplies.* |
| No GSTIN | A plain receipt | None. |

:::note GST is the shop's choice
A shop with no GSTIN sells and prints normally. Nothing is ever refused for a missing GSTIN, rate or
customer detail.
:::

## What a tax invoice shows

![A tax invoice. Taxable value is marked 1, CGST 2.5% 2 and SGST 2.5% 3.](1-tax-invoice.webp "Each line shows its HSN and GST rate too.")

[[1]] **Taxable value**, [[2]] **CGST** and [[3]] **SGST**, each with its rate.


- The shop's name, address, phone and **GSTIN**.
- A bill number like **INV/2026-27/0042** — one unbroken series per financial year. From the 10,000th bill
  of a year it is written **INV/26-27/10000**, so it never passes the 16 characters GST allows.
- Date, cashier, and **Served by** if chosen.
- Each line: quantity × price, **HSN** and **GST %**, any offer, the line total.
- **Taxable value**, **CGST** and **SGST** with their rates, round-off, total, how it was paid.
- For a business customer, or a bill of ₹50,000 or more: **Bill to** with their details. See
  [Business bills](/help/gst/business-bills) and [Bills of ₹50,000 or more](/help/gst/large-bills).

:::note Example
A ₹3,000 cotton saree with a ₹300 offer, 5% GST: line ₹2,700 · **Taxable value ₹2,571.43** · **CGST 2.5%
₹64.29** · **SGST 2.5% ₹64.28** · **Total ₹2,700**. Prices include GST; the till works it backwards.
:::

Your shop's GSTIN and registration are set in Inventory. See Inventory's guide:
[Shop details](https://inventory.scaleezy.com/help/settings/shop-details).

## GST on readymade clothes

Since 22 September 2025, the GST on a readymade garment depends on its price: **5% if one piece is ₹2,500 or
less before GST, 18% above.** Sarees, fabric and cloth by the metre stay at **5%** whatever the price.

- The till works it out for **each piece**, after every discount: the line's own offer and its share of a
  discount on the whole bill. So a discount can lower the rate: a ₹3,000 kurta with ₹600 off is ₹2,400, and 5%.
- Three pieces on one line are rated one piece at a time: three ₹2,000 kurtas are 5% each.
- Prices at the till include GST. A piece priced between **₹2,625 and ₹2,950** comes to more than ₹2,500 before
  GST at 5%, so it is charged **18%**, and the bill says so in a line under the tax.
- Which items follow this rule is set in Inventory (stitched items). On **More → Items** they show
  **5% or 18% GST by price**.
