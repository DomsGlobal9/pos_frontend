---
title: Inventory-உடன் இணைப்பு
summary: டில் தன் பொருட்கள், விலைகள், GST, கடை விவரங்களை Inventory-இலிருந்து பெற்று, ஒவ்வொரு பில், திருப்புதல், வசூல், ரைட்-ஆஃபையும் வரிசையாக அனுப்பும். "Sending to Inventory has stopped" என்றால் என்ன, என்ன செய்வது.
for: உரிமையாளர் இணைப்பார்; மேலாளர்கள் பார்க்கலாம்
minutes: 3
app: /inventory-link
appLabel: Inventory link
keywords: inventory link connect key refresh items catalogue sending stopped waiting to send being applied try again leave out notes from inventory sync stock இணைப்பு
---

**More → Inventory link** (**Settings**-இன் கீழும்).


![Inventory link பக்கம்.](1-link.webp "இணைந்த டில் காத்திருப்பவை, செயல்படுத்தப்படுபவை, கடைசியாக அனுப்பியவை காட்டும்.")

## Inventory-இலிருந்து என்ன வருகிறது

பொருட்கள், விலைகள், சலுகைகள், GST விகிதங்கள், ஸ்டாக், கடையின் பெயர், முகவரி, போன், GSTIN, லோகோ, தள்ளுபடி
வரம்பு, புள்ளிகள், ஸ்டோர் கிரெடிட். அவை தானே வரும்: Inventory மாற்றம் ஆன சில வினாடிகளில் டில்லுக்குச்
சொல்லும், திறந்த ஒவ்வொரு திரையும் reload இல்லாமல் புதுப்பிக்கும். உறுதிப்படுத்த **Check Inventory now**
உள்ளது.

## Inventory-க்கு என்ன செல்கிறது

ஒவ்வொரு பில், திருப்புதல், எக்ஸ்சேஞ்ச், நிலுவை வசூல், ரைட்-ஆஃப் — **ஒவ்வொன்றாக, வரிசையில்**, செலுத்தல் அதன் பில்லுக்கு
முன் ஒருபோதும் சேராமல். Inventory ஸ்டாக்கைக் கழிக்கும், பணத்தை நடந்த நாளின் Day Book-இல்
கணக்கிடும்.

பக்கம் **Waiting to send**, **Being applied in Inventory**, **Last sent** காட்டும்.

## டில்லை இணைக்கவும் (உரிமையாளர்)

Inventory-இல் key உருவாக்குங்கள் (Settings → POS (billing counter)), இங்கே பேஸ்ட் செய்து **Connect** அழுத்துங்கள். பிறகு
**Check Inventory now**. Boutique ஆப் நடத்தும் கடை key பேஸ்ட் செய்ய வேண்டாம்: அதன் Boutique நிர்வாகியின் POS ஸ்விட்ச்
இணைக்கும், வேலை செய்யாத key தானே மாறும். Inventory வழிகாட்டி:
[Connect your POS till](https://inventory.scaleezy.com/help/settings/pos-billing-counter).

## "Sending to Inventory has stopped"

மேலே உள்ள சிப் அதைச் சொல்லும், இந்தப் பக்கம் **ஏன்**, **எந்த பில்லில்** என்று சொல்லும். அதற்குப் பின் எல்லாம் பாதுகாப்பாக, வரிசையில்
காத்திருக்கும். பொதுவான காரணங்கள்:

- *An item on this bill is not in Inventory* — Inventory-இல் சேர்த்து, **I've fixed it — try again**.
- *Inventory no longer accepts this till's key* — அது மாற்றப்பட்டது; புதிய key பேஸ்ட் செய்யுங்கள்.

சரிசெய்ய முடியாதபோது, உரிமையாளர் காரணத்துடன் **அந்த ஒரு பில்லை விட்டுவிட**லாம்: வரிசை நகரும்,
பில் விடப்பட்டது என்று Inventory-க்குச் சொல்லப்படும்.

:::note Inventory புதுப்பிக்கப்படும்போது தானே காத்திருக்கும்
டில் அனுப்பும் பதிவு வகையை Inventory இன்னும் அறியவில்லை என்றால், டில் காத்திருந்து தானே மீண்டும்
அனுப்பும். அழுத்த எதுவும் இல்லை.
:::

## Inventory-இன் குறிப்புகள்

Inventory கவனித்தவை, உதாரணமாக *sold 1 more than Inventory had at this store; stock is now −2*. அவை
எதையும் நிறுத்தாது; அடுத்த ஸ்டாக் எண்ணிக்கைக்கு.
