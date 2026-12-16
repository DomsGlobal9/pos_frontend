---
title: Discounts, offers and price changes
summary: Offers come from Inventory and apply by themselves; a cashier can give a discount up to the shop's limit, a coupon code works when the customer has one, and anything more — or a changed price — needs a manager.
for: Cashiers, managers and the owner
minutes: 3
keywords: discount offer coupon code promo price change override reduce price limit percent manager approval festival
---

## Offers (automatic)

Offers are set up in Inventory. When an item is on offer, the till takes it off by itself and shows
*offer −₹300* under the line. Nothing to press. If Inventory cannot be reached, the till says *Offers could
not be checked* and sells at the normal price — never refuses the bill. How offers are set up is in
Inventory's guide: [How offers work](https://inventory.scaleezy.com/help/offers/how-offers-work).

## Coupon code

**More → Coupon code**, type the code. The till says **Code … applied**, or why it was not accepted.

## A discount on the bill

**More → Discount**, type the amount or percent. Up to the shop's limit (set in Inventory's
[Till rules](https://inventory.scaleezy.com/help/offers/till-rules)), a cashier gives it alone. Above it, the till asks for a manager's PIN with a reason. See
[Manager approval](/help/setup/manager-approval).


![Money off the whole bill, with 10% typed in the box marked 1.](1-discount.webp "End with % for a percentage, or type rupees.")

## Change the price of one item

Tap the price on the line (**Change the price of …**) and type the new price. A cashier always needs a
manager for this; a manager or owner can do it themselves. Reports count every changed price.

:::note Example
A ₹3,000 saree with a ₹300 offer, and a 10% discount in a shop whose limit is 10%: offer −₹300, discount −₹270,
the customer pays ₹2,430. A percent is always of what the offers left, and the bill prints it that way:
**Offers −₹300**, then **Discount 10% (on ₹2,700) −₹270**. The GST is worked out on what was charged.
:::

:::tip A discount can lower the GST on clothes
Readymade clothes pay 5% GST if one piece is ₹2,500 or less before GST, and 18% above. The till rates each piece after
every discount, so a ₹3,000 kurta with ₹600 off is ₹2,400 and pays 5%. Sarees and cloth sold by the metre always pay 5%.
The discount box says this whenever the bill has clothes. See [Which bill the till prints](/help/gst/which-bill).
:::
