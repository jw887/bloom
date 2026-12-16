// Bloom: daily "Breast changes" card, by phase of pregnancy.
// Each phase: weeks [from, to], title, how they may feel, why, and daily tips (one shown per day).
// Sources: Williams Obstetrics (26e) ch. 4 maternal physiology; NHS "Breast changes in pregnancy";
// ACOG "Breastfeeding your baby"; Neville et al. 2001 (lactogenesis); Pavlidis 2011 / ACOG on breast lumps in pregnancy.
const BREAST_PHASES = [
  { from: 0, to: 3, title: "Before the positive test",
    feel: ["Much like the days before a period: maybe a little full or tender", "Often nothing different at all yet"],
    why: "Progesterone after ovulation is the same hormone that makes breasts tender before a period, so it's hard to tell the two apart this early.",
    tips: ["A soft, well-fitting bra now can make the next few weeks more comfortable.", "No changes yet is completely normal.", "Breast tenderness is one of the earliest pregnancy signs for many women, but not for everyone."] },
  { from: 4, to: 8, title: "Early weeks: tender and tingly",
    feel: ["Sore, tender or tingly, sometimes enough to make hugs or lying on the front uncomfortable", "Fuller and heavier than usual", "Nipples more sensitive, sometimes prickly"],
    why: "Rising oestrogen and progesterone (plus hCG) start growing the milk ducts and increase blood flow to the breasts.",
    tips: ["A soft, non-wired bra or crop top, day and night, often helps the soreness.", "A warm shower or a cool compress can ease tenderness.", "Tell your partner if hugs hurt right now. It's very common and usually eases after the first trimester.", "Tenderness often comes and goes from day to day. On its own that is usually normal.", "Paracetamol is the usual safe choice for pain in pregnancy. Avoid ibuprofen unless your doctor says otherwise."] },
  { from: 9, to: 13, title: "End of trimester 1: changing look",
    feel: ["Still tender, often peaking around now before it eases", "Blue veins more visible under the skin", "Areolas getting darker and wider", "Small bumps on the areolas (Montgomery's tubercles) becoming more obvious"],
    why: "Blood volume is rising fast, so veins show more. Pigment cells respond to pregnancy hormones, darkening the areolas. The little bumps are oil glands that keep the nipple supple and give off a scent babies can find.",
    tips: ["Don't squeeze or pick at the little areola bumps. They're glands doing a job.", "Many women go up a cup size or more over pregnancy. Get measured once the soreness settles.", "Darker areolas may help a newborn with blurry vision find the breast.", "Gentle, unscented moisturiser helps if the skin feels tight or itchy."] },
  { from: 14, to: 20, title: "Trimester 2: easing and growing",
    feel: ["Tenderness usually settles", "Breasts keep growing and feel heavier", "Skin may itch as it stretches; stretch marks can appear"],
    why: "From around 16 weeks the breasts can begin making colostrum, the first milk (lactogenesis stage I). High progesterone keeps full milk production switched off until after birth.",
    tips: ["Now is a good time for a proper bra fitting: wide straps, no digging underwire, room to grow.", "Stretch marks are mostly down to genes and growth speed. Moisturiser helps itch more than it prevents marks.", "Comfortable maternity or nursing bras now can also see you through feeding later.", "Feeling less tender now is expected and nothing to worry about."] },
  { from: 21, to: 27, title: "Mid-pregnancy: maybe a little leaking",
    feel: ["Possibly a few drops of sticky yellow or clear fluid (colostrum), often on the bra or after a warm shower", "Areolas darker and larger", "Heavier, especially by evening"],
    why: "Colostrum is being made and stored. Some women leak, many never do, and either way it says nothing about how much milk they'll make later.",
    tips: ["Leaking? Washable or disposable breast pads in the bra keep things dry.", "No leaking is just as normal as leaking.", "Wash the breasts with plain water; soap can dry the nipples out.", "A light sleep bra can make night-time more comfortable as the breasts get heavier."] },
  { from: 28, to: 36, title: "Trimester 3: full and heavy",
    feel: ["Noticeably bigger and heavier; back or shoulder ache from the weight", "Leaking colostrum more likely", "Nipples may become more prominent"],
    why: "Ducts and milk-making glands (alveoli) keep multiplying. The breasts are basically ready; they're only waiting for the placenta to come out, which drops progesterone and switches milk on.",
    tips: ["Good support helps back ache: try a well-fitted bra and check straps aren't cutting in.", "Flat or inverted nipples? Most babies still feed well. Mention it at your antenatal check.", "A breastfeeding class or talk with your midwife in these weeks really helps.", "Ask at your clinic whether antenatal colostrum collection is recommended for you (often advised from 36–37 weeks, e.g. with diabetes)."] },
  { from: 37, to: 45, title: "Full term: ready to feed",
    feel: ["Full, heavy, sometimes leaking", "Possibly brief tightenings of the bump when the nipples are touched"],
    why: "Nipple stimulation releases oxytocin, the same hormone that triggers milk let-down and contractions.",
    tips: ["Only try hand-expressing colostrum if your midwife or doctor has advised it, and stop if it brings on contractions.", "Pack nursing bras, breast pads and nipple cream in the hospital bag.", "Your milk 'comes in' around day 2–4 after birth. Until then, small amounts of colostrum are all baby needs.", "Skin-to-skin straight after birth helps start breastfeeding."] }
];

const BREAST_REDFLAGS = "See your doctor for: a new lump that doesn't go away, bloody nipple discharge, skin dimpling or puckering, a nipple that newly turns inward, or a red, hot, painful patch with fever. Lumps in pregnancy are usually harmless but should always be checked.";

function breastPhase(w){ return BREAST_PHASES.find(p => w >= p.from && w <= p.to) || BREAST_PHASES[BREAST_PHASES.length - 1]; }
