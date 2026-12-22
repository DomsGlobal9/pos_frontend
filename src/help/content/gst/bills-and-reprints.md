---
title: Find a bill, reprint it or send it
summary: Every bill is in Bills — search it, print it again (marked DUPLICATE), save a PDF, or send it on WhatsApp with a link the customer can open any time.
for: Everyone
minutes: 2
app: /bills
appLabel: Bills
keywords: bills find bill search reprint duplicate copy pdf whatsapp share receipt link qr lost bill old bill
---

## 1. Find it

**More → Bills**. In [[1]] **Find a bill**, search by bill number (the last digits are enough), customer name or phone, and narrow
by when or how it was paid. Or scan the QR printed on the bill.


![The Bills list. Find a bill is marked 1.](1-bills.webp "Narrow it by when, or how it was paid.")

## 2. Print, PDF or WhatsApp

Open the bill:

- **Print** — on whatever printer the counter has (80 mm or A4).
- **PDF** — a file to save or attach.
- **Share** — opens WhatsApp with a thank-you message and the bill's link (when there is a customer).
- **WhatsApp** — instead of Share, when the shop's own number is linked: the till sends the bill PDF
  itself, from the shop's number, and the bill shows when it was sent, delivered and read.

The link opens the bill on the customer's own phone, any time — without your till.

## Print each bill by itself

A till with a receipt printer can print every bill the moment the sale is completed, with nobody pressing Print.
The printed one is the original; any later print of it says DUPLICATE.

1. A manager opens **More → Devices**, presses **Change** on that till, chooses **Print each bill by itself**, and
   presses **Save**.
2. On that computer, make the receipt printer Windows' default printer: **Settings → Bluetooth & devices →
   Printers & scanners**, turn off **Let Windows manage my default printer**, open the receipt printer and press
   **Set as default**.
3. So that Chrome prints straight away instead of showing its print box, open the POS from a shortcut made for it:
   right-click the desktop, **New → Shortcut**, and for its location type

   `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --app=https://pos.scaleezy.com`

   (with the address you open the POS at). Name it **POS**. Close every Chrome window, then open the POS from this
   shortcut from now on.

:::tip Still seeing the print box?
Chrome reads the shortcut only when it starts. If any Chrome window was already open, close all of them (check
the taskbar's hidden icons too) and open the POS from the shortcut again.
:::

:::note Which number sends it
**More → Settings → WhatsApp** shows the shop's number the till sends from. Anyone at the till can link
it there with **Link your WhatsApp**: on the shop's phone, open WhatsApp → Linked devices → Link a device
and scan the QR (or choose **Link with a code instead**). It can also be linked in Inventory; either way it
is one number, used by every ScaleEzy app. Each bill goes by itself after the sale,
once, to that bill's own customer, and so does a return's credit note; turn it off in **More → Settings → WhatsApp**. A newly linked number sends about 40
messages a day for its first two weeks, then 200. Anyone who replies STOP gets nothing more.
:::

## Bills that did not go on WhatsApp

If the shop's number is logged out or disconnected, the till says so in a pop-up right after the sale, and the
bill does not go. Link the number again in **More → Settings → WhatsApp**. Then open **Bills**, tick **Only bills
not sent on WhatsApp**, open each bill and press **WhatsApp** once.

A bill made while the internet was down goes by itself when it reaches the server.

:::note Reprints say DUPLICATE
Every copy after the first prints **DUPLICATE · COPY 2** (3, 4…) at the top, so two identical bills never
go round for the same sale.
:::

## Points on a reprint

Points earned and the balance appear once Inventory has the bill (seconds). The first paper copy may not
have them; a reprint and the online bill do.

## Status on a reprint

A kept or credit bill says where things stand **now**: **ON CREDIT** while owed, **CREDIT PAID IN FULL**
once paid, **COLLECTED** once handed over, **BALANCE WRITTEN OFF** if written off.
