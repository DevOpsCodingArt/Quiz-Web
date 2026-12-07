-- ============================================================================
-- db/seed/0002_starter_mcqs_seed.sql
-- Purpose: Idempotent starter bank of 34 verified MCQs across both flagship
--          job tracks (20 for PPSC Intelligence Officer BS-16 covering all 10
--          subjects; 14 for PSCA Safe City PCO covering all 7 subjects) so
--          Prepare, Mock, Progress, SEO Sample, and Admin screens have real
--          verified items immediately.
-- ============================================================================

begin;

with raw_mcqs(
  exam_slug, subject_slug, seq, question,
  opt_a, opt_b, opt_c, opt_d, corr_opt,
  why_md, extra_md, source_lbl, is_sample
) as (
  values
    -- ==================== PPSC INTELLIGENCE OFFICER (BS-16): 20 MCQs ====================
    ('ppsc-intelligence-officer-bs16', 'pakistan-studies', 1,
     'Who administered the oath of office to Quaid-e-Azam Muhammad Ali Jinnah as the first Governor-General of Pakistan on 15 August 1947?',
     'Lord Louis Mountbatten', 'Justice Mian Abdul Rashid', 'Liaquat Ali Khan', 'Sir Francis Mudie', 'B',
     'Justice Sir Mian Abdul Rashid, then Chief Justice of the Lahore High Court (and later first Chief Justice of Pakistan), administered the oath to Quaid-e-Azam in Karachi on 15 August 1947.',
     'Lord Mountbatten addressed the Constituent Assembly on 14 August 1947 but did not administer the Governor-General oath. Liaquat Ali Khan took oath as the first Prime Minister on 15 August 1947.',
     'PPSC One-Paper Past Papers', true),

    ('ppsc-intelligence-officer-bs16', 'pakistan-studies', 2,
     'The Objectives Resolution was passed by the First Constituent Assembly of Pakistan on which date?',
     '14 August 1948', '12 March 1949', '23 March 1956', '7 October 1958', 'B',
     'Prime Minister Liaquat Ali Khan moved the Objectives Resolution, and the Constituent Assembly adopted it on 12 March 1949 as the foundational constitutional principle of Pakistan.',
     'Originally placed as the Preamble to the 1956, 1962, and 1973 Constitutions, it was made a substantive part of the 1973 Constitution as Article 2-A in 1985.',
     'PPSC General Ability Archive', true),

    ('ppsc-intelligence-officer-bs16', 'pakistan-studies', 3,
     'Which Article of the 1973 Constitution of Pakistan guarantees the right to free and compulsory education for children aged 5 to 16 years?',
     'Article 19-A', 'Article 25-A', 'Article 37', 'Article 140-A', 'B',
     'Article 25-A was inserted through the 18th Constitutional Amendment (2010), obligating the State to provide free and compulsory education to all children aged five to sixteen.',
     'Article 19-A guarantees Right to Information, while Article 140-A mandates local government systems in each province.',
     'Constitution of Pakistan 1973', false),

    ('ppsc-intelligence-officer-bs16', 'current-affairs', 1,
     'Which city hosts the permanent Secretariat of the Shanghai Cooperation Organisation (SCO)?',
     'Astana', 'Tashkent', 'Beijing', 'Moscow', 'C',
     'The SCO Secretariat is permanently headquartered in Beijing, China, while the Regional Anti-Terrorist Structure (RATS) Executive Committee is based in Tashkent, Uzbekistan.',
     'Pakistan became a full member of the SCO in June 2017 at the Astana Summit and hosted the 23rd SCO Council of Heads of Government meeting in Islamabad in October 2024.',
     'PPSC Current Affairs', true),

    ('ppsc-intelligence-officer-bs16', 'current-affairs', 2,
     'What is the official term length of the Secretary-General of the United Nations?',
     '4 years', '5 years', '6 years', '7 years', 'B',
     'The UN Secretary-General is appointed by the General Assembly on the recommendation of the Security Council for a renewable five-year term.',
     'Antonio Guterres began his first term on 1 January 2017 and was re-appointed for a second five-year term running through 31 December 2026.',
     'UN Charter & PPSC Past Papers', false),

    ('ppsc-intelligence-officer-bs16', 'general-knowledge', 1,
     'The Strait of Hormuz connects the Persian Gulf with which body of water?',
     'Red Sea', 'Gulf of Oman', 'Mediterranean Sea', 'Bay of Bengal', 'B',
     'The Strait of Hormuz lies between Iran and Oman/UAE, linking the Persian Gulf to the Gulf of Oman and onward to the Arabian Sea.',
     'Roughly a fifth of global petroleum liquids transit the Strait of Hormuz, making it one of the most tested chokepoints in PPSC GK papers.',
     'PPSC World Geography & GK', true),

    ('ppsc-intelligence-officer-bs16', 'general-knowledge', 2,
     'Where is the headquarters of the International Court of Justice (ICJ) located?',
     'Geneva', 'Vienna', 'The Hague', 'New York', 'C',
     'The International Court of Justice sits at the Peace Palace in The Hague, Netherlands—the only one of the six principal UN organs located outside New York.',
     'The ICJ consists of 15 judges elected for nine-year terms by the UN General Assembly and Security Council.',
     'PPSC GK Past Papers', false),

    ('ppsc-intelligence-officer-bs16', 'islamic-studies', 1,
     'Which Surah of the Holy Quran does not begin with Bismillah-ir-Rahman-ir-Rahim?',
     'Surah Al-Anfal', 'Surah At-Taubah', 'Surah An-Naml', 'Surah Al-Mulk', 'B',
     'Surah At-Taubah (Surah 9, also called Al-Bara''ah) is the only Surah in the Holy Quran that does not open with Bismillah.',
     'Conversely, Surah An-Naml (Surah 27) contains Bismillah twice: once at its opening and once in verse 30 inside Prophet Sulaiman''s letter.',
     'PPSC Islamiat Past Papers', true),

    ('ppsc-intelligence-officer-bs16', 'islamic-studies', 2,
     'In which Hijri year was the Treaty of Hudaybiyyah signed?',
     '4 AH', '5 AH', '6 AH', '8 AH', 'C',
     'The Treaty of Hudaybiyyah was concluded in Dhul-Qa''dah 6 AH (628 CE) between Prophet Muhammad (PBUH) and the Quraysh of Makkah.',
     'The Holy Quran refers to the Treaty of Hudaybiyyah in Surah Al-Fath as a "Manifest Victory" (Fath-un-Mubeen).',
     'PPSC Islamiat Archive', false),

    ('ppsc-intelligence-officer-bs16', 'english', 1,
     'Choose the closest synonym of the word "EPHEMERAL":',
     'Permanent', 'Short-lived', 'Mysterious', 'Abundant', 'B',
     '"Ephemeral" means lasting for a very short time—so "short-lived" (or transient/fleeting) is its exact synonym.',
     'Common exam antonyms of ephemeral include perpetual, enduring, and permanent.',
     'PPSC English Vocabulary', true),

    ('ppsc-intelligence-officer-bs16', 'english', 2,
     'Select the grammatically correct preposition: "The inquiry officer insisted ___ reviewing the original register."',
     'to', 'on', 'for', 'with', 'B',
     'The verb "insist" takes the fixed preposition "on" followed by a gerund ("insisted on reviewing").',
     'Avoid pairing "insist" with an infinitive ("insist to review" is incorrect in formal English).',
     'PPSC Grammar & Usage', false),

    ('ppsc-intelligence-officer-bs16', 'everyday-science', 1,
     'Deficiency of which vitamin is the primary cause of night blindness (nyctalopia)?',
     'Vitamin A', 'Vitamin B12', 'Vitamin C', 'Vitamin D', 'A',
     'Vitamin A (retinol) is essential for synthesizing rhodopsin, the light-sensitive pigment in retinal rod cells required for low-light vision.',
     'Quick revision: Vitamin B1 deficiency -> Beriberi; Vitamin C -> Scurvy; Vitamin D -> Rickets/Osteomalacia.',
     'PPSC Everyday Science', true),

    ('ppsc-intelligence-officer-bs16', 'everyday-science', 2,
     'Which gas makes up approximately 78% of Earth''s dry atmosphere by volume?',
     'Oxygen', 'Carbon dioxide', 'Nitrogen', 'Argon', 'C',
     'Dry air consists of about 78.08% nitrogen (N2), 20.95% oxygen (O2), 0.93% argon, and ~0.04% carbon dioxide.',
     'Note the phrasing: "dry atmosphere" excludes variable water vapor (0–4%).',
     'PPSC Everyday Science', false),

    ('ppsc-intelligence-officer-bs16', 'basic-computer-studies', 1,
     'In Microsoft Excel, every formula must begin with which character?',
     '#', '=', '@', '$', 'B',
     'An equals sign (=) instructs Excel to evaluate the cell entry as a formula or function rather than literal text.',
     'The dollar sign ($) is used inside formulas to lock absolute cell references such as $A$1.',
     'PPSC Basic Computer Studies', true),

    ('ppsc-intelligence-officer-bs16', 'basic-computer-studies', 2,
     'Which type of computer memory is volatile and loses its stored contents when power is turned off?',
     'ROM', 'SSD', 'RAM', 'EEPROM', 'C',
     'RAM (Random Access Memory) requires continuous electrical power to retain active instructions and data, making it volatile.',
     'ROM, EEPROM, and SSD flash memory are non-volatile and preserve stored firmware or files without power.',
     'PPSC Computer Fundamentals', false),

    ('ppsc-intelligence-officer-bs16', 'basic-mathematics', 1,
     'If 15% of a number is 45, what is the number?',
     '250', '300', '350', '450', 'B',
     'Let the number be x: 0.15x = 45, so x = 45 / 0.15 = 4500 / 15 = 300.',
     'Mental shortcut: 15% = 45 means 5% = 15, so 100% = 20 × 15 = 300.',
     'PPSC Quantitative Reasoning', true),

    ('ppsc-intelligence-officer-bs16', 'basic-mathematics', 2,
     'A train covers 180 km in 2 hours and 30 minutes. What is its average speed in km/h?',
     '60 km/h', '68 km/h', '72 km/h', '75 km/h', 'C',
     'Average speed = Distance / Time = 180 km / 2.5 hours = 72 km/h.',
     'Always convert minutes into decimal hours before dividing (30 min = 0.5 h).',
     'PPSC Basic Mathematics', false),

    ('ppsc-intelligence-officer-bs16', 'geography', 1,
     'Which mountain pass connects Peshawar in Pakistan with Jalalabad in Afghanistan?',
     'Bolan Pass', 'Khyber Pass', 'Khunjerab Pass', 'Lowari Pass', 'B',
     'The historic Khyber Pass cuts through the Spin Ghar (Safed Koh) range linking Peshawar (Khyber Pakhtunkhwa) to Jalalabad.',
     'Khunjerab Pass links Gilgit-Baltistan with Xinjiang, China; Bolan Pass connects Sibi with Quetta in Balochistan.',
     'PPSC Pakistan Geography', true),

    ('ppsc-intelligence-officer-bs16', 'geography', 2,
     'Which is the longest river flowing through Pakistan?',
     'River Jhelum', 'River Chenab', 'River Indus', 'River Sutlej', 'C',
     'The Indus River stretches roughly 3,180 km from the Tibetan Plateau through Ladakh, Gilgit-Baltistan, KP, Punjab, and Sindh into the Arabian Sea.',
     'Its five major eastern tributaries in Punjab—Jhelum, Chenab, Ravi, Beas, and Sutlej—join at Panjnad before meeting the Indus at Mithankot.',
     'PPSC Pakistan Geography', false),

    ('ppsc-intelligence-officer-bs16', 'urdu', 1,
     'Who authored the famous Urdu poetry collection "Bang-e-Dra" (1924)?',
     'Mirza Ghalib', 'Allama Muhammad Iqbal', 'Faiz Ahmed Faiz', 'Altaf Hussain Hali', 'B',
     'Bang-e-Dra ("The Call of the Marching Bell"), published in 1924, was Allama Muhammad Iqbal''s first Urdu philosophical poetry collection.',
     'Iqbal''s other major Urdu collections include Bal-e-Jibril (1935) and Zarb-e-Kalim (1936).',
     'PPSC Urdu Literature', false),

    -- ==================== PSCA SAFE CITY PCO (2026): 14 MCQs ====================
    ('psca-pco-2026', 'basic-computer-ms-office', 1,
     'In Microsoft Word, which keyboard shortcut opens the "Find and Replace" dialog directly on the Replace tab?',
     'Ctrl + F', 'Ctrl + H', 'Ctrl + R', 'Ctrl + Shift + R', 'B',
     'Ctrl + H opens Find and Replace directly on the Replace tab in MS Word, Excel, and PowerPoint.',
     'Ctrl + F opens the Navigation/Find pane, whereas Ctrl + R aligns text to the right in MS Word.',
     'PSCA PCO Office Automation', true),

    ('psca-pco-2026', 'basic-computer-ms-office', 2,
     'Which Microsoft Excel function returns the count of cells in a range that meet a single given condition?',
     'COUNT', 'COUNTA', 'COUNTIF', 'SUMIF', 'C',
     'COUNTIF(range, criteria) counts cells satisfying one criterion, such as counting emergency calls marked "Resolved".',
     'Use COUNTIFS when matching multiple criteria simultaneously, and COUNTA to count all non-empty cells.',
     'PSCA PCO MS Office', true),

    ('psca-pco-2026', 'it-and-networking', 1,
     'Which layer of the OSI model is responsible for logical addressing (IP addresses) and packet routing between networks?',
     'Data Link Layer (Layer 2)', 'Network Layer (Layer 3)', 'Transport Layer (Layer 4)', 'Session Layer (Layer 5)', 'B',
     'Layer 3 (Network Layer) handles logical IP addressing and routes packets across interconnected networks using routers.',
     'Layer 2 handles MAC addressing and switches; Layer 4 handles end-to-end TCP/UDP ports and reliability.',
     'PSCA PCO Networking Core', true),

    ('psca-pco-2026', 'it-and-networking', 2,
     'What is the default TCP port number used by HTTPS (HTTP over TLS/SSL)?',
     '21', '53', '80', '443', 'D',
     'HTTPS uses TCP port 443 by default to encrypt web traffic over TLS.',
     'Common exam ports: FTP=21, SSH=22, SMTP=25, DNS=53, HTTP=80, HTTPS=443.',
     'PSCA PCO Networking Core', true),

    ('psca-pco-2026', 'it-and-networking', 3,
     'Which network protocol automatically assigns IP addresses, subnet masks, and default gateways to devices on a LAN?',
     'DNS', 'ARP', 'DHCP', 'ICMP', 'C',
     'DHCP (Dynamic Host Configuration Protocol) dynamically leases IP configuration parameters to client hosts via the DORA handshake (Discover, Offer, Request, Acknowledge).',
     'DNS translates domain names to IP addresses; ARP resolves IPv4 addresses to local MAC addresses.',
     'PSCA PCO Networking Core', true),

    ('psca-pco-2026', 'english', 1,
     'Choose the correct indirect narration: The dispatcher said, "Send an ambulance immediately."',
     'The dispatcher ordered to send an ambulance immediately.', 'The dispatcher asked that send an ambulance immediately.', 'The dispatcher said to sent an ambulance immediately.', 'The dispatcher told that an ambulance send immediately.', 'A',
     'Imperative direct speech converts to indirect speech using a reporting verb (ordered/instructed/requested) plus the to-infinitive ("to send").',
     'Time adverbs like "now" change to "then", while "immediately" remains unchanged.',
     'PSCA PCO English', true),

    ('psca-pco-2026', 'english', 2,
     'Identify the antonym of "CONCISE":',
     'Brief', 'Verbose', 'Clear', 'Exact', 'B',
     '"Concise" means expressing much in few words; "verbose" means using more words than necessary.',
     'In emergency dispatch logs, concise incident summaries cut response latency.',
     'PSCA PCO English', false),

    ('psca-pco-2026', 'pakistan-current-affairs', 1,
     'What is the unified emergency helpline number operated by Punjab Safe Cities Authority (PSCA) across Punjab?',
     '1122', '15', '130', '1915', 'B',
     'PSCA operates the Integrated Command, Control and Communication (PPIC3) Police Emergency Helpline 15 across Punjab.',
     '1122 is Rescue Punjab emergency medical/fire service; 130 is National Highways & Motorway Police helpline.',
     'PSCA Official Mandate', true),

    ('psca-pco-2026', 'pakistan-current-affairs', 2,
     'In which city was Pakistan''s first Punjab Safe Cities Authority (PPIC3) center inaugurated?',
     'Rawalpindi', 'Multan', 'Lahore', 'Faisalabad', 'C',
     'The first Punjab Police Integrated Command, Control and Communication (PPIC3) center was established in Lahore (Qurban Lines).',
     'Following Lahore, PSCA expanded Smart Safe City centers across major Punjab districts.',
     'PSCA Mandate & Current Affairs', false),

    ('psca-pco-2026', 'data-sciences', 1,
     'In statistics, which measure of central tendency is least affected by extreme outlier values?',
     'Arithmetic Mean', 'Median', 'Range', 'Standard Deviation', 'B',
     'The median depends only on the middle ordered value(s), so extreme high or low outliers do not pull it the way they skew the arithmetic mean.',
     'Range and standard deviation measure dispersion (spread), not central tendency.',
     'PSCA PCO Data Sciences', true),

    ('psca-pco-2026', 'data-sciences', 2,
     'In SQL, which clause filters grouped aggregate results after a GROUP BY operation?',
     'WHERE', 'HAVING', 'ORDER BY', 'DISTINCT', 'B',
     'WHERE filters individual rows before grouping, whereas HAVING filters aggregated groups produced by GROUP BY (e.g., HAVING COUNT(*) > 10).',
     'Standard SQL logical execution order: FROM -> WHERE -> GROUP BY -> HAVING -> SELECT -> ORDER BY.',
     'PSCA PCO Data Sciences', false),

    ('psca-pco-2026', 'artificial-intelligence', 1,
     'Training a machine-learning model using input data paired with known ground-truth output labels is called:',
     'Unsupervised learning', 'Supervised learning', 'Reinforcement learning', 'Dimensionality reduction', 'B',
     'Supervised learning learns a mapping from labeled (input, target) pairs—used for tasks like Automatic Number Plate Recognition (ANPR) classification.',
     'Unsupervised learning finds clusters or structure in unlabeled data; reinforcement learning optimizes reward via environment interaction.',
     'PSCA PCO AI Fundamentals', true),

    ('psca-pco-2026', 'artificial-intelligence', 2,
     'When a machine-learning model achieves very high accuracy on training data but performs poorly on unseen test data, this problem is called:',
     'Underfitting', 'Overfitting', 'Normalization', 'Tokenization', 'B',
     'Overfitting occurs when a model memorizes noise and specifics in the training set rather than generalizable patterns.',
     'Common remedies include cross-validation, regularization, dropout, and gathering more diverse training samples.',
     'PSCA PCO AI Fundamentals', false),

    ('psca-pco-2026', 'iq-analytical-reasoning', 1,
     'Find the next number in the sequence: 3, 7, 15, 31, 63, ___',
     '95', '125', '127', '128', 'C',
     'Each term equals (previous term × 2) + 1: 3×2+1=7, 7×2+1=15, 15×2+1=31, 31×2+1=63, so 63×2+1 = 127.',
     'Equivalent closed form: 2^(n+1) - 1 (4-1=3, 8-1=7, ..., 128-1=127).',
     'PSCA PCO Analytical Reasoning', true)
)
insert into public.mcqs (
  exam_id, subject_id, subject_seq, content_hash,
  question, option_a, option_b, option_c, option_d, option_e,
  correct_option, correct_answer,
  explanation_why_md, explanation_extra_md, source_label,
  is_public_sample, status
)
select
  e.id,
  s.id,
  r.seq,
  encode(
    sha256(
      convert_to(
        lower(regexp_replace(r.question || '||' || (
          case r.corr_opt
            when 'A' then r.opt_a
            when 'B' then r.opt_b
            when 'C' then r.opt_c
            when 'D' then r.opt_d
          end
        ), '\s+', ' ', 'g')),
        'UTF8'
      )
    ),
    'hex'
  ),
  r.question,
  r.opt_a, r.opt_b, r.opt_c, r.opt_d, '',
  r.corr_opt::char(1),
  case r.corr_opt
    when 'A' then r.opt_a
    when 'B' then r.opt_b
    when 'C' then r.opt_c
    when 'D' then r.opt_d
  end,
  r.why_md,
  r.extra_md,
  r.source_lbl,
  r.is_sample,
  'verified'::public.mcq_status
from raw_mcqs r
join public.exams e on e.slug = r.exam_slug
join public.subjects s on s.exam_id = e.id and s.slug = r.subject_slug
on conflict (exam_id, content_hash) do update
  set explanation_why_md   = excluded.explanation_why_md,
      explanation_extra_md = excluded.explanation_extra_md,
      source_label         = excluded.source_label,
      is_public_sample     = excluded.is_public_sample,
      status               = 'verified';

commit;
