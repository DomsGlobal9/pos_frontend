---
title: Inventory से लिंक
summary: टिल अपना सामान, दाम, GST और दुकान के विवरण Inventory से लेता है, और हर बिल, रिटर्न, वसूली और राइट-ऑफ़ क्रम से वापस भेजता है। "Sending to Inventory has stopped" का मतलब और क्या करें।
for: मालिक जोड़ता है; मैनेजर पढ़ सकते हैं
minutes: 3
app: /inventory-link
appLabel: Inventory link
keywords: inventory link connect key refresh items catalogue sending stopped waiting to send being applied try again leave out notes from inventory sync stock लिंक
---

**More → Inventory link** (**Settings** के नीचे भी)।


![Inventory link पेज।](1-link.webp "जुड़ा टिल दिखाता है कि क्या इंतज़ार में, लागू हो रहा और आख़िरी बार भेजा है।")

## Inventory से क्या आता है

सामान, दाम, ऑफ़र, GST रेट, स्टॉक, दुकान का नाम, पता, फ़ोन और GSTIN, लोगो, छूट
सीमा, पॉइंट्स और स्टोर क्रेडिट। ये खुद आते हैं: Inventory बदलाव के कुछ सेकंड में टिल को
बताता है, और हर खुली स्क्रीन बिना reload के दोबारा बनती है। पक्का करना हो तो **Check Inventory now**
है।

## Inventory को क्या जाता है

हर बिल, रिटर्न, एक्सचेंज, बकाया वसूली और राइट-ऑफ़ — **एक-एक करके, क्रम में**, ताकि
भुगतान अपने बिल से पहले कभी न पहुँचे। Inventory स्टॉक निकालता है, और पैसा अपनी Day Book में
उस दिन गिनता है जिस दिन हुआ।

पेज **Waiting to send**, **Being applied in Inventory** और **Last sent** दिखाता है।

## टिल जोड़ें (मालिक)

Inventory में key बनाएँ (Settings → POS (billing counter)), यहाँ पेस्ट करें, और **Connect**। फिर
**Check Inventory now**। Boutique ऐप वाली दुकान को कोई key पेस्ट नहीं करनी: उसका Boutique एडमिन का POS स्विच
उसे जोड़ता है, और जो key काम करना बंद करे वह खुद बदल जाती है। Inventory की गाइड:
[Connect your POS till](https://inventory.scaleezy.com/help/settings/pos-billing-counter)।

## "Sending to Inventory has stopped"

ऊपर की चिप यह कहती है, और यह पेज बताता है **क्यों** और **किस बिल पर**। उसके बाद का सब सुरक्षित, क्रम में
इंतज़ार करता है। आम कारण:

- *An item on this bill is not in Inventory* — Inventory में जोड़ें, फिर **I've fixed it — try again**।
- *Inventory no longer accepts this till's key* — वह बदली गई; नई key पेस्ट करें।

जब ठीक न हो सके, मालिक कारण के साथ **वह एक बिल छोड़** सकता है: कतार आगे बढ़ती है, और
Inventory को बताया जाता है कि बिल छोड़ा गया।

:::note Inventory अपडेट हो रहा हो तो खुद इंतज़ार करता है
अगर Inventory ने अभी टिल का भेजा रिकॉर्ड प्रकार नहीं सीखा, तो टिल इंतज़ार करता है और खुद फिर
भेजता है। कुछ दबाना नहीं।
:::

## Inventory के नोट

Inventory ने जो देखा, जैसे *sold 1 more than Inventory had at this store; stock is now −2*। ये
कुछ रोकते नहीं; अगली स्टॉक गिनती के लिए हैं।
