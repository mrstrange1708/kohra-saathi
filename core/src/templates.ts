import type { Fused } from './types.js';
import type { Lang, Source } from './types.js';

export const TEMPLATE_KEYS = ['headsUp', 'stopAhead', 'ownerApproved', 'notStopped', 'resume', 'noStop', 'dataMissing'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
type Book = Record<TemplateKey, string>;

/** Hand-written driver copy for all 10 languages (spec §4.5, §4.8). Safety text never goes through machine translation. */
export const TEMPLATES: Record<Lang, Book> = {
  hi: {
    headsUp: 'आगे {km} किलोमीटर पर कोहरा है, {vis} ({source})। रफ़्तार {speed} किलोमीटर प्रति घंटा रखिए, फ़ॉग लाइट जलाइए।',
    stopAhead: 'आगे {km} किलोमीटर पर घना कोहरा है, {vis} ({source})। {stop} पर रुक जाइए, {stopKm} किलोमीटर।',
    ownerApproved: '{owner} जी ने कहा है, रुक जाओ, देरी की चिंता मत करो।',
    notStopped: 'कृपया रुक जाइए। आगे घना कोहरा है। {stop} {stopKm} किलोमीटर पर है।',
    resume: 'कोहरा कम हो गया है ({vis})। अब चल सकते हो, {speed} किलोमीटर प्रति घंटा तक।',
    noStop: 'अगले ले-बाय में पूरी तरह साइड में रुकिए, हैज़र्ड लाइट जलाइए, हाईवे पर मत रुकिए।',
    dataMissing: 'आगे {km} किलोमीटर पर कोहरे की जानकारी नहीं मिल रही। सावधानी से, {speed} किलोमीटर प्रति घंटा तक चलिए।',
  },
  pa: {
    headsUp: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਧੁੰਦ ਹੈ, {vis} ({source})। ਰਫ਼ਤਾਰ {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਰੱਖੋ, ਫੌਗ ਲਾਈਟ ਜਗਾਓ।",
    stopAhead: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਸੰਘਣੀ ਧੁੰਦ ਹੈ, {vis} ({source})। {stop} 'ਤੇ ਰੁਕ ਜਾਓ, {stopKm} ਕਿਲੋਮੀਟਰ।",
    ownerApproved: '{owner} ਜੀ ਨੇ ਕਿਹਾ ਹੈ, ਰੁਕ ਜਾਓ, ਦੇਰੀ ਦੀ ਚਿੰਤਾ ਨਾ ਕਰੋ।',
    notStopped: "ਕਿਰਪਾ ਕਰਕੇ ਰੁਕ ਜਾਓ। ਅੱਗੇ ਸੰਘਣੀ ਧੁੰਦ ਹੈ। {stop} {stopKm} ਕਿਲੋਮੀਟਰ 'ਤੇ ਹੈ।",
    resume: 'ਧੁੰਦ ਘੱਟ ਹੋ ਗਈ ਹੈ ({vis})। ਹੁਣ ਚੱਲ ਸਕਦੇ ਹੋ, {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਤੱਕ।',
    noStop: "ਅਗਲੇ ਲੇ-ਬਾਏ ਵਿੱਚ ਪੂਰੀ ਤਰ੍ਹਾਂ ਸਾਈਡ 'ਤੇ ਰੁਕੋ, ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ, ਹਾਈਵੇ 'ਤੇ ਨਾ ਰੁਕੋ।",
    dataMissing: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਧੁੰਦ ਦੀ ਜਾਣਕਾਰੀ ਨਹੀਂ ਮਿਲ ਰਹੀ। ਸਾਵਧਾਨੀ ਨਾਲ, {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਤੱਕ ਚੱਲੋ।",
  },
  bn: {
    headsUp: 'সামনে {km} কিলোমিটার দূরে কুয়াশা আছে, {vis} ({source})। গতি ঘণ্টায় {speed} কিলোমিটারে রাখুন, ফগ লাইট জ্বালান।',
    stopAhead: 'সামনে {km} কিলোমিটার দূরে ঘন কুয়াশা, {vis} ({source})। {stopKm} কিলোমিটার পরে {stop}-এ থামুন।',
    ownerApproved: '{owner} বলেছেন, থেমে যান, দেরির চিন্তা করবেন না।',
    notStopped: 'দয়া করে থামুন। সামনে ঘন কুয়াশা। {stop} {stopKm} কিলোমিটার দূরে।',
    resume: 'কুয়াশা কমেছে ({vis})। এখন চালাতে পারেন, ঘণ্টায় {speed} কিলোমিটার পর্যন্ত।',
    noStop: 'পরের লে-বাইতে রাস্তার একদম পাশে থামুন, হ্যাজার্ড লাইট জ্বালান, হাইওয়ের উপর থামবেন না।',
    dataMissing: 'সামনে {km} কিলোমিটারে কুয়াশার তথ্য পাওয়া যাচ্ছে না। সাবধানে চালান, ঘণ্টায় {speed} কিলোমিটার পর্যন্ত।',
  },
  ta: {
    headsUp: 'முன்னால் {km} கிலோமீட்டரில் பனிமூட்டம் உள்ளது, {vis} ({source}). வேகத்தை மணிக்கு {speed} கிலோமீட்டராக வைத்து, ஃபாக் லைட்டை போடுங்கள்.',
    stopAhead: 'முன்னால் {km} கிலோமீட்டரில் அடர்ந்த பனிமூட்டம், {vis} ({source}). {stopKm} கிலோமீட்டரில் உள்ள {stop}-இல் நிறுத்துங்கள்.',
    ownerApproved: '{owner} சொல்லிவிட்டார்: நிறுத்துங்கள், தாமதத்தைப் பற்றி கவலைப்பட வேண்டாம்.',
    notStopped: 'தயவுசெய்து நிறுத்துங்கள். முன்னால் அடர்ந்த பனிமூட்டம். {stop} {stopKm} கிலோமீட்டரில் உள்ளது.',
    resume: 'பனிமூட்டம் குறைந்துவிட்டது ({vis}). இப்போது மணிக்கு {speed} கிலோமீட்டர் வரை ஓட்டலாம்.',
    noStop: 'அடுத்த ஓய்வு இடத்தில் சாலையோரம் முழுமையாக ஒதுங்கி நிறுத்துங்கள், ஹசார்ட் லைட்டை போடுங்கள், நெடுஞ்சாலையில் நிறுத்த வேண்டாம்.',
    dataMissing: 'முன்னால் {km} கிலோமீட்டரில் பனிமூட்டத் தகவல் கிடைக்கவில்லை. கவனமாக, மணிக்கு {speed} கிலோமீட்டர் வரை ஓட்டுங்கள்.',
  },
  te: {
    headsUp: 'ముందు {km} కిలోమీటర్ల దగ్గర పొగమంచు ఉంది, {vis} ({source}). వేగం గంటకు {speed} కిలోమీటర్లు ఉంచండి, ఫాగ్ లైట్లు వేయండి.',
    stopAhead: 'ముందు {km} కిలోమీటర్ల దగ్గర దట్టమైన పొగమంచు, {vis} ({source}). {stopKm} కిలోమీటర్ల దూరంలో ఉన్న {stop} దగ్గర ఆపండి.',
    ownerApproved: '{owner} గారు చెప్పారు: ఆపండి, ఆలస్యం గురించి చింతించకండి.',
    notStopped: 'దయచేసి ఆపండి. ముందు దట్టమైన పొగమంచు ఉంది. {stop} {stopKm} కిలోమీటర్ల దూరంలో ఉంది.',
    resume: 'పొగమంచు తగ్గింది ({vis}). ఇప్పుడు గంటకు {speed} కిలోమీటర్ల వరకు నడపవచ్చు.',
    noStop: 'తర్వాతి లే-బైలో రోడ్డు పక్కకు పూర్తిగా తీసి ఆపండి, హజార్డ్ లైట్లు వేయండి, హైవే మీద ఆపకండి.',
    dataMissing: 'ముందు {km} కిలోమీటర్ల దగ్గర పొగమంచు సమాచారం అందడం లేదు. జాగ్రత్తగా, గంటకు {speed} కిలోమీటర్ల వరకు నడపండి.',
  },
  mr: {
    headsUp: 'पुढे {km} किलोमीटरवर धुकं आहे, {vis} ({source}). वेग ताशी {speed} किलोमीटर ठेवा, फॉग लाइट लावा.',
    stopAhead: 'पुढे {km} किलोमीटरवर दाट धुकं आहे, {vis} ({source}). {stopKm} किलोमीटरवरच्या {stop} इथे थांबा.',
    ownerApproved: '{owner} यांनी सांगितलं आहे, थांबा, उशिराची काळजी करू नका.',
    notStopped: 'कृपया थांबा. पुढे दाट धुकं आहे. {stop} {stopKm} किलोमीटरवर आहे.',
    resume: 'धुकं कमी झालं आहे ({vis}). आता ताशी {speed} किलोमीटरपर्यंत चालवू शकता.',
    noStop: 'पुढच्या ले-बायमध्ये गाडी पूर्ण बाजूला घेऊन थांबा, हॅझर्ड लाइट लावा, हायवेवर थांबू नका.',
    dataMissing: 'पुढे {km} किलोमीटरवर धुक्याची माहिती मिळत नाही. सावधपणे, ताशी {speed} किलोमीटरपर्यंत चालवा.',
  },
  gu: {
    headsUp: 'આગળ {km} કિલોમીટરે ધુમ્મસ છે, {vis} ({source}). ઝડપ કલાકના {speed} કિલોમીટર રાખો, ફોગ લાઇટ ચાલુ કરો.',
    stopAhead: 'આગળ {km} કિલોમીટરે ગાઢ ધુમ્મસ છે, {vis} ({source}). {stopKm} કિલોમીટરે આવેલા {stop} પર રોકાઈ જાઓ.',
    ownerApproved: '{owner} જી કહે છે: રોકાઈ જાઓ, મોડું થાય તેની ચિંતા ન કરો.',
    notStopped: 'કૃપા કરીને રોકાઈ જાઓ. આગળ ગાઢ ધુમ્મસ છે. {stop} {stopKm} કિલોમીટરે છે.',
    resume: 'ધુમ્મસ ઓછું થયું છે ({vis}). હવે કલાકના {speed} કિલોમીટર સુધી ચલાવી શકો છો.',
    noStop: 'આગળના લે-બાયમાં ગાડી પૂરી બાજુએ લઈને રોકો, હેઝાર્ડ લાઇટ ચાલુ કરો, હાઇવે પર ન રોકો.',
    dataMissing: 'આગળ {km} કિલોમીટરે ધુમ્મસની માહિતી મળતી નથી. સાવધાનીથી, કલાકના {speed} કિલોમીટર સુધી ચલાવો.',
  },
  kn: {
    headsUp: 'ಮುಂದೆ {km} ಕಿಲೋಮೀಟರ್‌ನಲ್ಲಿ ಮಂಜು ಇದೆ, {vis} ({source}). ವೇಗವನ್ನು ಗಂಟೆಗೆ {speed} ಕಿಲೋಮೀಟರ್‌ಗೆ ಇಡಿ, ಫಾಗ್ ಲೈಟ್ ಹಾಕಿ.',
    stopAhead: 'ಮುಂದೆ {km} ಕಿಲೋಮೀಟರ್‌ನಲ್ಲಿ ದಟ್ಟ ಮಂಜು, {vis} ({source}). {stopKm} ಕಿಲೋಮೀಟರ್ ದೂರದ {stop} ಬಳಿ ನಿಲ್ಲಿಸಿ.',
    ownerApproved: '{owner} ಅವರು ಹೇಳಿದ್ದಾರೆ: ನಿಲ್ಲಿಸಿ, ತಡವಾಗುವ ಬಗ್ಗೆ ಚಿಂತಿಸಬೇಡಿ.',
    notStopped: 'ದಯವಿಟ್ಟು ನಿಲ್ಲಿಸಿ. ಮುಂದೆ ದಟ್ಟ ಮಂಜು ಇದೆ. {stop} {stopKm} ಕಿಲೋಮೀಟರ್ ದೂರದಲ್ಲಿದೆ.',
    resume: 'ಮಂಜು ಕಡಿಮೆಯಾಗಿದೆ ({vis}). ಈಗ ಗಂಟೆಗೆ {speed} ಕಿಲೋಮೀಟರ್‌ವರೆಗೆ ಓಡಿಸಬಹುದು.',
    noStop: 'ಮುಂದಿನ ಲೇ-ಬೈನಲ್ಲಿ ರಸ್ತೆಯ ಪಕ್ಕಕ್ಕೆ ಪೂರ್ತಿ ಸರಿಸಿ ನಿಲ್ಲಿಸಿ, ಹಜಾರ್ಡ್ ಲೈಟ್ ಹಾಕಿ, ಹೆದ್ದಾರಿಯ ಮೇಲೆ ನಿಲ್ಲಿಸಬೇಡಿ.',
    dataMissing: 'ಮುಂದೆ {km} ಕಿಲೋಮೀಟರ್‌ನಲ್ಲಿ ಮಂಜಿನ ಮಾಹಿತಿ ಸಿಗುತ್ತಿಲ್ಲ. ಎಚ್ಚರಿಕೆಯಿಂದ, ಗಂಟೆಗೆ {speed} ಕಿಲೋಮೀಟರ್‌ವರೆಗೆ ಓಡಿಸಿ.',
  },
  ml: {
    headsUp: 'മുന്നിൽ {km} കിലോമീറ്ററിൽ മൂടൽമഞ്ഞുണ്ട്, {vis} ({source}). വേഗം മണിക്കൂറിൽ {speed} കിലോമീറ്ററാക്കുക, ഫോഗ് ലൈറ്റ് ഇടുക.',
    stopAhead: 'മുന്നിൽ {km} കിലോമീറ്ററിൽ കനത്ത മൂടൽമഞ്ഞ്, {vis} ({source}). {stopKm} കിലോമീറ്റർ അകലെയുള്ള {stop}-ൽ നിർത്തുക.',
    ownerApproved: '{owner} പറഞ്ഞു: നിർത്തുക, വൈകുന്നതിനെക്കുറിച്ച് വിഷമിക്കേണ്ട.',
    notStopped: 'ദയവായി നിർത്തുക. മുന്നിൽ കനത്ത മൂടൽമഞ്ഞാണ്. {stop} {stopKm} കിലോമീറ്റർ അകലെയാണ്.',
    resume: 'മൂടൽമഞ്ഞ് കുറഞ്ഞു ({vis}). ഇനി മണിക്കൂറിൽ {speed} കിലോമീറ്റർ വരെ ഓടിക്കാം.',
    noStop: 'അടുത്ത ലേ-ബൈയിൽ റോഡിന്റെ വശത്തേക്ക് പൂർണമായി മാറ്റി നിർത്തുക, ഹസാർഡ് ലൈറ്റ് ഇടുക, ഹൈവേയിൽ നിർത്തരുത്.',
    dataMissing: 'മുന്നിൽ {km} കിലോമീറ്ററിൽ മൂടൽമഞ്ഞിന്റെ വിവരം കിട്ടുന്നില്ല. ശ്രദ്ധയോടെ, മണിക്കൂറിൽ {speed} കിലോമീറ്റർ വരെ ഓടിക്കുക.',
  },
  ur: {
    headsUp: 'آگے {km} کلومیٹر پر دھند ہے، {vis} ({source})۔ رفتار {speed} کلومیٹر فی گھنٹہ رکھیے، فوگ لائٹ جلائیے۔',
    stopAhead: 'آگے {km} کلومیٹر پر گھنی دھند ہے، {vis} ({source})۔ {stopKm} کلومیٹر پر {stop} پر رک جائیے۔',
    ownerApproved: '{owner} جی نے کہا ہے، رک جاؤ، دیر کی فکر مت کرو۔',
    notStopped: 'براہ کرم رک جائیے۔ آگے گھنی دھند ہے۔ {stop} {stopKm} کلومیٹر پر ہے۔',
    resume: 'دھند کم ہو گئی ہے ({vis})۔ اب {speed} کلومیٹر فی گھنٹہ تک چل سکتے ہو۔',
    noStop: 'اگلے لے بائی میں پوری طرح سائیڈ میں رکیے، ہیزرڈ لائٹ جلائیے، ہائی وے پر مت رکیے۔',
    dataMissing: 'آگے {km} کلومیٹر پر دھند کی معلومات نہیں مل رہی۔ احتیاط سے، {speed} کلومیٹر فی گھنٹہ تک چلیے۔',
  },
};

export const SOURCE_LABEL: Record<Lang, Record<Source, string>> = {
  hi: { MEASURED: 'हवाई अड्डे पर मापा गया', OFFICIAL: 'सरकारी चेतावनी', ESTIMATE: 'अनुमान', NONE: 'जानकारी नहीं' },
  pa: { MEASURED: "ਹਵਾਈ ਅੱਡੇ 'ਤੇ ਮਾਪਿਆ", OFFICIAL: 'ਸਰਕਾਰੀ ਚੇਤਾਵਨੀ', ESTIMATE: 'ਅੰਦਾਜ਼ਾ', NONE: 'ਜਾਣਕਾਰੀ ਨਹੀਂ' },
  bn: { MEASURED: 'বিমানবন্দরে মাপা', OFFICIAL: 'সরকারি সতর্কতা', ESTIMATE: 'আনুমানিক', NONE: 'তথ্য নেই' },
  ta: { MEASURED: 'விமான நிலையத்தில் அளந்தது', OFFICIAL: 'அரசு எச்சரிக்கை', ESTIMATE: 'மதிப்பீடு', NONE: 'தகவல் இல்லை' },
  te: { MEASURED: 'విమానాశ్రయంలో కొలిచినది', OFFICIAL: 'ప్రభుత్వ హెచ్చరిక', ESTIMATE: 'అంచనా', NONE: 'సమాచారం లేదు' },
  mr: { MEASURED: 'विमानतळावर मोजलेलं', OFFICIAL: 'सरकारी इशारा', ESTIMATE: 'अंदाज', NONE: 'माहिती नाही' },
  gu: { MEASURED: 'એરપોર્ટ પર માપેલું', OFFICIAL: 'સરકારી ચેતવણી', ESTIMATE: 'અંદાજ', NONE: 'માહિતી નથી' },
  kn: { MEASURED: 'ವಿಮಾನ ನಿಲ್ದಾಣದಲ್ಲಿ ಅಳೆದದ್ದು', OFFICIAL: 'ಸರ್ಕಾರಿ ಎಚ್ಚರಿಕೆ', ESTIMATE: 'ಅಂದಾಜು', NONE: 'ಮಾಹಿತಿ ಇಲ್ಲ' },
  ml: { MEASURED: 'വിമാനത്താവളത്തിൽ അളന്നത്', OFFICIAL: 'സർക്കാർ മുന്നറിയിപ്പ്', ESTIMATE: 'ഏകദേശം', NONE: 'വിവരമില്ല' },
  ur: { MEASURED: 'ہوائی اڈے پر ناپا گیا', OFFICIAL: 'سرکاری انتباہ', ESTIMATE: 'اندازہ', NONE: 'معلومات نہیں' },
};

/** A trip's language as one we have hand-written copy for; anything else hears Hindi. */
export const asLang = (l: unknown): Lang => (typeof l === 'string' && Object.hasOwn(TEMPLATES, l) ? (l as Lang) : 'hi');

export const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map(m => m[1]);

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (vars[k] === undefined) throw new Error(`missing template var: ${k}`);
    return String(vars[k]);
  });
}

export const render = (lang: Lang, key: TemplateKey, vars: Record<string, string | number>) => fill(TEMPLATES[lang][key], vars);

/** Visibility words for a template, unit included so each language can put it where its grammar wants it:
 * the number if we have one, else IMD's band for an official warning ("under 200 m"), else "?". */
const BAND_MAX: Partial<Record<Fused['category'], number>> = { VERY_DENSE: 50, DENSE: 200, MODERATE: 500, SHALLOW: 1000 };
export const UNIT: Record<Lang | 'en', string> = {
  hi: 'मीटर', pa: 'ਮੀਟਰ', bn: 'মিটার', ta: 'மீட்டர்', te: 'మీటర్లు', mr: 'मीटर', gu: 'મીટર', kn: 'ಮೀಟರ್', ml: 'മീറ്റർ', ur: 'میٹر', en: 'm',
};
const UNDER: Record<Lang | 'en', (n: number) => string> = {
  hi: n => `${n} मीटर से कम`, pa: n => `${n} ਮੀਟਰ ਤੋਂ ਘੱਟ`, en: n => `under ${n} m`, bn: n => `${n} মিটারের কম`, ta: n => `${n} மீட்டருக்கும் குறைவு`,
  te: n => `${n} మీటర్ల కంటే తక్కువ`, mr: n => `${n} मीटरपेक्षा कमी`, gu: n => `${n} મીટરથી ઓછું`, kn: n => `${n} ಮೀಟರ್‌ಗಿಂತ ಕಡಿಮೆ`, ml: n => `${n} മീറ്ററിൽ താഴെ`, ur: n => `${n} میٹر سے کم`,
};
export const metres = (n: number, lang: Lang | 'en') => `${Math.round(n)} ${UNIT[lang]}`;
export function visText(f: Fused, lang: Lang | 'en'): string {
  if (f.visM !== undefined) return metres(f.visM, lang);
  const n = BAND_MAX[f.category];
  return n ? UNDER[lang](n) : '?';
}
