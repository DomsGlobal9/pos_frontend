---
title: अकाउंटेंट का Excel
summary: किसी भी तारीख का हर बिल और क्रेडिट नोट GST के साथ डाउनलोड करें — छह शीट: बिल, रेट के हिसाब से GST, GSTR-1 के लिए HSN सारांश, बिका सामान, दिन और गिफ़्ट वाउचर — या एक CSV।
for: मालिक
minutes: 2
app: /connections
appLabel: Connections
keywords: accountant export excel csv gst return gstr-1 hsn summary b2b b2c download ca tally अकाउंटेंट
---

**More → Connections → Sales for your accountant**।

1. [[1]] **From** और [[2]] **To** चुनें।
2. [[3]] **Download Excel** (या **Download CSV**) दबाएँ।


![Sales for your accountant। From पर 1, To पर 2 और Download Excel पर 3 का निशान है।](1-export.webp "CSV में वही बिल एक ही शीट में हैं।")

## छह शीट

- **Bills** — हर बिल और क्रेडिट नोट: नंबर, तारीख, ग्राहक, **जिस GSTIN पर जारी हुआ**, टैक्सेबल
  वैल्यू, CGST, SGST, IGST, राउंड-ऑफ़, कुल, और भुगतान कैसे। जो पैसा कभी नहीं आया उसे वही नाम
  दिया जाता है — *Not received*, *Being checked*, *Written off* — कभी paid नहीं।
- **GST by rate** — हर बिल GST रेट के हिसाब से बँटा।
- **HSN summary** — **GSTR-1 table 12** के लिए: HSN और रेट से, बिज़नेस (B2B) और उपभोक्ता (B2C) अलग,
  क्रेडिट नोट घटाकर। मीटर से बिका कपड़ा UQC **MTR** वाली अपनी पंक्ति में, मीटर में; पीस **NOS**।
- **Items sold** — तारीखों में बिका हर सामान: कोड, नाम, रंग, साइज़ और ग्रुप, बिके, लौटे पीस और रकम,
  शुद्ध, और अभी कितने बचे। नीचे कुल। कपड़ा मीटर में (**Unit** कॉलम
  **m** लिखता है), पीस के नीचे अपने कुल के साथ।
- **Days** — हर दिन का कुल।
- **Gift vouchers** — इन टिल पर बेचे वाउचर (और भुगतान कैसे), बिलों पर इस्तेमाल, और वाउचर पर
  लौटे। ये बिक्री नहीं हैं, इसलिए दूसरी शीट में नहीं: दुकान को सामान में चुकाना है, और
  GST वाउचर इस्तेमाल होने पर सामान पर लगता है। वाउचर दुकान के हर स्टोर पर चलते हैं, इसलिए जो
  **still owed** है वह Inventory → Settings → Money → Day Book (Gift vouchers) में, और वाउचर-दर-वाउचर
  Customers → Gift vouchers में है।

:::note सिर्फ़ टिल के बिल
टिल के बिल काउंटर का GST रिकॉर्ड हैं। Inventory में कहीं और बने बिल Inventory की अपनी
रिपोर्ट में हैं।
:::
