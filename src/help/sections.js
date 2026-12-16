/**
 * The till's guide, in the order a shop meets it: start, sell, take the money, credit and orders,
 * after the sale, the end of the day, and what runs behind. Each page is content/<section id>/<page>.md
 * and says which screen it is about (`app:`), so the "?" on that screen opens it. A page listed here
 * with no file yet is left out of the menu.
 *
 * Built the same way as Inventory's Help Center (src/help there), so the two read and work alike;
 * where a subject is Inventory's own (items, prices, points rules, the Day Book), a page here says so
 * in a line and links to Inventory's guide rather than repeating it.
 */
export const SECTIONS = [
  { id: 'start', title: 'Start here', icon: 'Compass',
    blurb: 'Your job at the till -- cashier, manager or owner -- and the words used on it.',
    pages: ['cashier', 'manager', 'owner', 'open-the-till', 'find-your-way', 'words-we-use'] },
  { id: 'selling', title: 'Selling', icon: 'ShoppingBag',
    blurb: 'Make a bill: items, the customer, who served, discounts and offers, parking a bill.',
    pages: ['make-a-bill', 'customers', 'served-by', 'discounts-and-offers', 'park-a-bill'] },
  { id: 'payments', title: 'Payments', icon: 'Wallet',
    blurb: 'Every way a customer can pay: cash, UPI, any card machine, points, store credit, split.',
    pages: ['how-customers-can-pay', 'upi', 'card-machine', 'payments-to-check', 'points-and-store-credit', 'gift-vouchers'] },
  { id: 'orders', title: 'Orders and credit', icon: 'ClipboardList',
    blurb: 'Kept for the customer, sold on credit (udhaar), collecting what is owed, writing it off.',
    pages: ['kept-orders', 'sell-on-credit', 'collect-what-is-owed', 'write-off'] },
  { id: 'gst', title: 'GST and bills', icon: 'FileText',
    blurb: 'Which bill the till prints, business (B2B) bills, Rs 50,000+ bills, reprints and sharing.',
    pages: ['which-bill', 'business-bills', 'large-bills', 'bills-and-reprints'] },
  { id: 'returns', title: 'Returns and exchanges', icon: 'Undo2',
    blurb: 'Take something back, swap it for something else, and the credit note that goes with it.',
    pages: ['return', 'exchange'] },
  { id: 'day', title: 'Shifts and the day', icon: 'Clock',
    blurb: 'Open and count the drawer, cash in and out, close the shift and close the day.',
    pages: ['shift-and-drawer', 'close-the-day'] },
  { id: 'reports', title: 'Reports and the accountant', icon: 'BarChart3',
    blurb: 'How the day went, sales by salesperson, GST by rate, and the Excel for your accountant.',
    pages: ['reports', 'sales-by-salesperson', 'accountant-export'] },
  { id: 'setup', title: 'Set up and staff', icon: 'Settings',
    blurb: 'Staff and PINs, what needs a manager, shop settings, devices and connections.',
    pages: ['staff-and-pins', 'manager-approval', 'settings', 'items-and-stock', 'devices'] },
  { id: 'behind', title: 'Internet and Inventory', icon: 'Wifi',
    blurb: 'When the internet drops, and how the till keeps Inventory up to date.',
    pages: ['when-the-internet-drops', 'inventory-link'] }
];

/*
 * The section names and lines in every language (16 Dec, owner: "all how it works also should be in all langs").
 * Screen names stay English, as on the till. A missing one falls back to the English above (sectionTitle/sectionBlurb).
 */
const WORDS = {
  start: {
    titles: { hi: 'यहाँ से शुरू करें', te: 'ఇక్కడ మొదలుపెట్టండి', ta: 'இங்கே தொடங்குங்கள்', kn: 'ಇಲ್ಲಿಂದ ಆರಂಭಿಸಿ' },
    blurbs: { hi: 'टिल पर आपका काम — कैशियर, मैनेजर या मालिक — और उस पर इस्तेमाल होने वाले शब्द।', te: 'టిల్ దగ్గర మీ పని — క్యాషియర్, మేనేజర్ లేదా యజమాని — అందులో వాడే పదాలు.', ta: 'டில்லில் உங்கள் வேலை — காசாளர், மேலாளர் அல்லது உரிமையாளர் — அதில் பயன்படும் சொற்கள்.', kn: 'ಟಿಲ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಕೆಲಸ — ಕ್ಯಾಷಿಯರ್, ಮ್ಯಾನೇಜರ್ ಅಥವಾ ಮಾಲೀಕ — ಮತ್ತು ಅದರಲ್ಲಿ ಬಳಸುವ ಪದಗಳು.' }
  },
  selling: {
    titles: { hi: 'बिक्री', te: 'అమ్మకం', ta: 'விற்பனை', kn: 'ಮಾರಾಟ' },
    blurbs: { hi: 'बिल बनाएँ: सामान, ग्राहक, किसने दिखाया, छूट और ऑफ़र, बिल पार्क करना।', te: 'బిల్లు చేయండి: వస్తువులు, కస్టమర్, ఎవరు చూపించారు, డిస్కౌంట్లు, ఆఫర్లు, బిల్లు పార్క్ చేయడం.', ta: 'பில் போடுங்கள்: பொருட்கள், வாடிக்கையாளர், யார் காட்டினார், தள்ளுபடி, சலுகைகள், பில்லை நிறுத்தி வைப்பது.', kn: 'ಬಿಲ್ ಮಾಡಿ: ಸಾಮಾನುಗಳು, ಗ್ರಾಹಕ, ಯಾರು ತೋರಿಸಿದರು, ರಿಯಾಯಿತಿ ಮತ್ತು ಆಫರ್‌ಗಳು, ಬಿಲ್ ಪಾರ್ಕ್ ಮಾಡುವುದು.' }
  },
  payments: {
    titles: { hi: 'भुगतान', te: 'చెల్లింపులు', ta: 'பணம் பெறுதல்', kn: 'ಪಾವತಿಗಳು' },
    blurbs: { hi: 'ग्राहक के भुगतान के हर तरीके: कैश, UPI, कोई भी कार्ड मशीन, पॉइंट्स, स्टोर क्रेडिट, बँटा हुआ भुगतान।', te: 'కస్టమర్ చెల్లించే ప్రతి విధానం: క్యాష్, UPI, ఏ కార్డ్ మెషీన్ అయినా, పాయింట్లు, స్టోర్ క్రెడిట్, విభజించిన చెల్లింపు.', ta: 'வாடிக்கையாளர் செலுத்தும் எல்லா வழிகளும்: பணம், UPI, எந்த கார்டு இயந்திரமும், புள்ளிகள், ஸ்டோர் கிரெடிட், பிரித்துச் செலுத்துதல்.', kn: 'ಗ್ರಾಹಕರು ಪಾವತಿಸುವ ಎಲ್ಲಾ ವಿಧಾನಗಳು: ನಗದು, UPI, ಯಾವುದೇ ಕಾರ್ಡ್ ಮೆಷಿನ್, ಪಾಯಿಂಟ್ಸ್, ಸ್ಟೋರ್ ಕ್ರೆಡಿಟ್, ಹಂಚಿದ ಪಾವತಿ.' }
  },
  orders: {
    titles: { hi: 'ऑर्डर और उधार', te: 'ఆర్డర్లు, అప్పు', ta: 'ஆர்டர்களும் கடனும்', kn: 'ಆರ್ಡರ್‌ಗಳು ಮತ್ತು ಸಾಲ' },
    blurbs: { hi: 'ग्राहक के लिए रखा सामान, उधार पर बिक्री, बकाया वसूलना, उसे माफ़ करना।', te: 'కస్టమర్ కోసం ఉంచినవి, అప్పు మీద అమ్మకం, బాకీ వసూలు, దాన్ని మాఫీ చేయడం.', ta: 'வாடிக்கையாளருக்காக வைத்தவை, கடனில் விற்பனை, நிலுவை வசூல், அதைத் தள்ளுபடி செய்வது.', kn: 'ಗ್ರಾಹಕರಿಗಾಗಿ ಇಟ್ಟದ್ದು, ಸಾಲದ ಮಾರಾಟ, ಬಾಕಿ ವಸೂಲಿ, ಅದನ್ನು ಮನ್ನಾ ಮಾಡುವುದು.' }
  },
  gst: {
    titles: { hi: 'GST और बिल', te: 'GST, బిల్లులు', ta: 'GST-யும் பில்களும்', kn: 'GST ಮತ್ತು ಬಿಲ್‌ಗಳು' },
    blurbs: { hi: 'टिल कौन-सा बिल छापता है, बिज़नेस (B2B) बिल, Rs 50,000+ के बिल, दोबारा छापना और भेजना।', te: 'టిల్ ఏ బిల్లు ప్రింట్ చేస్తుంది, బిజినెస్ (B2B) బిల్లులు, Rs 50,000+ బిల్లులు, మళ్ళీ ప్రింట్ చేయడం, పంపడం.', ta: 'டில் எந்த பில்லை அச்சிடுகிறது, வணிக (B2B) பில்கள், Rs 50,000+ பில்கள், மறு அச்சு, அனுப்புதல்.', kn: 'ಟಿಲ್ ಯಾವ ಬಿಲ್ ಮುದ್ರಿಸುತ್ತದೆ, ವ್ಯವಹಾರ (B2B) ಬಿಲ್‌ಗಳು, Rs 50,000+ ಬಿಲ್‌ಗಳು, ಮರುಮುದ್ರಣ ಮತ್ತು ಕಳುಹಿಸುವುದು.' }
  },
  returns: {
    titles: { hi: 'रिटर्न और एक्सचेंज', te: 'రిటర్న్‌లు, ఎక్స్‌ఛేంజ్‌లు', ta: 'திருப்பித் தருதலும் மாற்றுதலும்', kn: 'ರಿಟರ್ನ್ ಮತ್ತು ಎಕ್ಸ್‌ಚೇಂಜ್' },
    blurbs: { hi: 'कुछ वापस लें, उसे किसी और चीज़ से बदलें, और उसके साथ आने वाला क्रेडिट नोट।', te: 'ఏదైనా వెనక్కి తీసుకోవడం, వేరే దానితో మార్చడం, దానితో వచ్చే క్రెడిట్ నోట్.', ta: 'ஒன்றைத் திரும்பப் பெறுதல், வேறொன்றுக்கு மாற்றுதல், அதனுடன் வரும் கிரெடிட் நோட்.', kn: 'ಏನನ್ನಾದರೂ ವಾಪಸ್ ಪಡೆಯುವುದು, ಬೇರೆಯದಕ್ಕೆ ಬದಲಿಸುವುದು, ಅದರೊಂದಿಗೆ ಬರುವ ಕ್ರೆಡಿಟ್ ನೋಟ್.' }
  },
  day: {
    titles: { hi: 'शिफ़्ट और दिन', te: 'షిఫ్ట్‌లు, రోజు', ta: 'ஷிஃப்டும் நாளும்', kn: 'ಶಿಫ್ಟ್ ಮತ್ತು ದಿನ' },
    blurbs: { hi: 'ड्रॉअर खोलें और गिनें, कैश डालें और निकालें, शिफ़्ट बंद करें और दिन बंद करें।', te: 'డ్రాయర్ తెరిచి లెక్కించండి, క్యాష్ వేయడం తీయడం, షిఫ్ట్ మూసివేయడం, రోజు మూసివేయడం.', ta: 'டிராயரைத் திறந்து எண்ணுங்கள், பணம் போடுதல் எடுத்தல், ஷிஃப்டை மூடுதல், நாளை மூடுதல்.', kn: 'ಡ್ರಾಯರ್ ತೆರೆದು ಎಣಿಸಿ, ನಗದು ಹಾಕುವುದು ತೆಗೆಯುವುದು, ಶಿಫ್ಟ್ ಮುಚ್ಚುವುದು, ದಿನ ಮುಚ್ಚುವುದು.' }
  },
  reports: {
    titles: { hi: 'रिपोर्ट और अकाउंटेंट', te: 'రిపోర్టులు, అకౌంటెంట్', ta: 'அறிக்கைகளும் கணக்காளரும்', kn: 'ವರದಿಗಳು ಮತ್ತು ಅಕೌಂಟೆಂಟ್' },
    blurbs: { hi: 'दिन कैसा गया, सेल्सपर्सन के हिसाब से बिक्री, रेट के हिसाब से GST, और आपके अकाउंटेंट के लिए Excel।', te: 'రోజు ఎలా గడిచింది, సేల్స్‌పర్సన్ వారీగా అమ్మకాలు, రేట్ వారీగా GST, మీ అకౌంటెంట్ కోసం Excel.', ta: 'நாள் எப்படிப் போனது, விற்பனையாளர் வாரியாக விற்பனை, விகித வாரியாக GST, உங்கள் கணக்காளருக்கான Excel.', kn: 'ದಿನ ಹೇಗೆ ಹೋಯಿತು, ಸೇಲ್ಸ್‌ಪರ್ಸನ್ ಪ್ರಕಾರ ಮಾರಾಟ, ದರದ ಪ್ರಕಾರ GST, ನಿಮ್ಮ ಅಕೌಂಟೆಂಟ್‌ಗೆ Excel.' }
  },
  setup: {
    titles: { hi: 'सेटअप और स्टाफ़', te: 'సెటప్, స్టాఫ్', ta: 'அமைப்பும் பணியாளர்களும்', kn: 'ಸೆಟಪ್ ಮತ್ತು ಸಿಬ್ಬಂದಿ' },
    blurbs: { hi: 'स्टाफ़ और PIN, किन कामों में मैनेजर चाहिए, दुकान की सेटिंग, डिवाइस और कनेक्शन।', te: 'స్టాఫ్, PIN లు, ఏ పనులకు మేనేజర్ కావాలి, షాప్ సెట్టింగ్‌లు, డివైస్‌లు, కనెక్షన్లు.', ta: 'பணியாளர்களும் PIN-களும், எதற்கு மேலாளர் தேவை, கடை அமைப்புகள், சாதனங்கள், இணைப்புகள்.', kn: 'ಸಿಬ್ಬಂದಿ ಮತ್ತು PIN, ಯಾವುದಕ್ಕೆ ಮ್ಯಾನೇಜರ್ ಬೇಕು, ಅಂಗಡಿ ಸೆಟ್ಟಿಂಗ್‌ಗಳು, ಸಾಧನಗಳು ಮತ್ತು ಸಂಪರ್ಕಗಳು.' }
  },
  behind: {
    titles: { hi: 'इंटरनेट और Inventory', te: 'ఇంటర్నెట్, Inventory', ta: 'இணையமும் Inventory-யும்', kn: 'ಇಂಟರ್ನೆಟ್ ಮತ್ತು Inventory' },
    blurbs: { hi: 'जब इंटरनेट चला जाए, और टिल Inventory को कैसे अपडेट रखता है।', te: 'ఇంటర్నెట్ పోయినప్పుడు, టిల్ Inventory ని ఎలా అప్‌డేట్‌గా ఉంచుతుంది.', ta: 'இணையம் போனால், டில் Inventory-ஐ எப்படிப் புதுப்பித்து வைக்கிறது.', kn: 'ಇಂಟರ್ನೆಟ್ ಹೋದಾಗ, ಮತ್ತು ಟಿಲ್ Inventory ಅನ್ನು ಹೇಗೆ ಅಪ್‌ಡೇಟ್ ಆಗಿ ಇಡುತ್ತದೆ.' }
  }
};
for (const s of SECTIONS) Object.assign(s, WORDS[s.id] ?? {});
