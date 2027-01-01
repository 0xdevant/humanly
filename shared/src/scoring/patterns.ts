/**
 * Humanly phrase library. Each category counts once per post.
 * "lint" entries adapt selected MIT-licensed ai-slop-lint core patterns.
 * See extension/THIRD_PARTY_NOTICES.txt and PATTERNS.md for provenance.
 */
export const PATTERN_VERSION = 4;

interface PhraseGroup {
  id: string;
  label: string;
  source: "lint" | "project";
  opening?: boolean;
  phrases: readonly string[];
}

export const PHRASE_GROUPS: readonly PhraseGroup[] = [
  {
    id: "assistant", label: "Assistant disclaimer", source: "lint",
    phrases: ["as an ai language model", "as a large language model", "as an ai assistant"],
  },
  {
    id: "cutoff", label: "Model knowledge disclaimer", source: "project",
    phrases: [
      "as of my last knowledge update", "my knowledge cutoff is", "my training data only goes up to",
      "as of my knowledge cutoff",
    ],
  },
  {
    id: "draft", label: "Draft instructions", source: "project",
    phrases: [
      "here's a polished version", "here's a revised version", "here's a more concise version",
      "here's a suggested reply", "here's a reply you can use", "here are three possible replies",
      "here's a rewrite of your", "here's a rewritten version", "here's a tweet you can post",
      "here's a more engaging version", "here's a natural sounding reply",
      "here's a response you could use", "here's a punchier version", "here's a more casual version",
    ],
  },
  {
    id: "agreement", label: "Stock compliment", source: "lint", opening: true,
    phrases: [
      "great question", "excellent question", "that's a great question", "that's an excellent point",
      "that's a really good point", "you're absolutely right", "you are absolutely right",
      "you're completely right", "you're spot on", "that's a solid point",
    ],
  },
  {
    id: "preamble", label: "Assistant introduction", source: "lint",
    phrases: [
      "sure here's", "i'd be happy to help", "i'd be happy to explain", "i'd be glad to assist",
      "here's a comprehensive breakdown", "here's a detailed breakdown", "here's a quick overview of",
      "here's a comprehensive overview", "here's a detailed summary of",
    ],
  },
  {
    id: "signoff", label: "Offer of further help", source: "lint",
    phrases: [
      "i hope this helps", "i hope this clarifies", "feel free to ask if you have",
      "let me know if you have any other questions", "let me know if you need more details",
      "let me know if you need further assistance", "feel free to reach out if you have any questions",
    ],
  },
  {
    id: "revision", label: "Offer to revise the draft", source: "project",
    phrases: [
      "would you like me to make it", "would you like me to rewrite",
      "let me know if you'd like me to", "let me know if you want it shorter",
      "let me know if you want a different tone", "i can also tailor this",
      "feel free to tweak it", "feel free to customize it", "want me to make it more",
    ],
  },
  {
    id: "hook", label: "Attention hook", source: "project",
    phrases: [
      "nobody is talking about this", "no one is talking about this", "what nobody tells you",
      "what no one tells you", "what most people miss", "what everyone gets wrong",
      "what nobody is talking about", "the part nobody talks about", "the part no one talks about",
      "here's what most people get wrong", "most people are sleeping on",
      "this changes everything", "nobody is ready for this", "i wish i knew this sooner",
      "here's why that matters", "the uncomfortable truth is", "here's the brutal truth",
      "stop scrolling", "this might be the most important thread",
    ],
  },
  {
    id: "tease", label: "Teaser", source: "lint",
    phrases: [
      "here's the kicker", "here's the catch", "here's the thing", "the crazy part",
      "the wild part", "the best part", "the key takeaway", "the bottom line is",
    ],
  },
  {
    id: "emphasis", label: "Emphasis cue", source: "lint",
    phrases: ["let that sink in", "read that again", "buckle up", "think about that"],
  },
  {
    id: "engagement", label: "Engagement request", source: "project",
    phrases: [
      "bookmark this for later", "save this for later", "save this thread",
      "bookmark this thread", "follow for more", "follow me for more", "like and repost",
      "like and retweet", "like and follow", "drop your thoughts below",
      "drop a comment below", "repost to help others", "share this with someone who",
      "comment below and i'll send", "tag someone who needs", "reply below and i'll dm",
      "repost the first tweet", "if you found this thread useful",
    ],
  },
  {
    id: "roadmap", label: "Stock introduction", source: "lint",
    phrases: [
      "let's dive in", "let's dive into", "let's dive deeper", "let's break this down",
      "let's unpack this", "without further ado", "before we dive in",
      "in this post we'll explore", "in this guide we'll explore", "in this article we will",
    ],
  },
  {
    id: "era", label: "Generic scene setting", source: "lint",
    phrases: [
      "in today's fast paced world", "in today's digital age", "in today's ever evolving",
      "in an increasingly digital world", "in the ever evolving landscape",
      "in the rapidly evolving world", "in this ever changing landscape",
    ],
  },
  {
    id: "hype", label: "Promotional language", source: "lint",
    phrases: [
      "a game changer", "a paradigm shift", "unlock the full potential", "unleash the power of",
      "unlock the power of", "harness the power of", "seamless integration", "seamless experience",
      "robust and scalable solution", "a holistic approach", "elevate your workflow",
    ],
  },
  {
    id: "filler", label: "Formulaic language", source: "lint",
    phrases: [
      "delve into", "delving into", "delve deeper", "a rich tapestry", "an intricate tapestry",
      "a testament to", "paving the way for", "navigate the complexities",
      "underscoring the importance", "showcasing the power of", "highlighting the significance",
    ],
  },
  {
    id: "closing", label: "Stock conclusion", source: "lint",
    phrases: ["in conclusion", "to sum up", "to summarize", "at the end of the day", "all in all"],
  },
];

export const STRUCTURES = [
  // Require the full renderer syntax. Ordinary links, references like [1]
  // and the word "citation" give no evidence.
  { id: "citation_markup", label: "Unrendered assistant citation",
    pattern: /(?:\bcontentreference\[oaicite:\d{1,5}\]\{index=\d{1,5}\}|\ue200cite(?:\ue202turn\d{1,5}(?:search|view|news|file)\d{1,5}){1,10}\ue201)/u },
  { id: "placeholder", label: "Unfilled draft field",
    pattern: /\[(?:insert (?:your )?(?:link|name|brand|company name|example|statistic|product name|personal story) here|在此插入(?:連結|链接|姓名|品牌名稱|品牌名称)|inserta aquí (?:el enlace|tu nombre)|ここに(?:リンク|名前)を挿入)\]/u },
  { id: "keyword", label: "A comment in exchange for a direct message",
    pattern: /\b(?:comment|reply(?: with)?) (?:\||[\p{L}\p{N}]{1,18}) (?:below )?(?:and|&) i(?:'ll| will) (?:dm|send) you\b/u },
  { id: "contrast", label: "Contrast pivot",
    pattern: /\b(?:(?:it|that|this)(?:'s| is) not|isn't|not just) [^.!?\n]{1,72}[,.:—–-]\s*(?:it|that|this)(?:'s| is) \p{L}/u },
  { id: "parallel", label: "Paired commands",
    pattern: /\b(?:stop [^.!?\n]{2,48}[.,—–-]\s*start|you don't need [^.!?\n]{2,60}[.,—–-]\s*you need) \p{L}/u },
  { id: "answer", label: "Question and answer",
    pattern: /(?:\?\s*(?:yes|no|exactly|absolutely|precisely)\b[.!]|\b(?:the result|the verdict|the takeaway|the answer|why does this matter)\?\s+\p{L})/u },
  { id: "cadence", label: "Repeated short negations",
    pattern: /\b(no|not) [\p{L} ]{2,24}\.\s+\1 [\p{L} ]{2,24}\.\s+just \p{L}/u },
  { id: "list", label: "Emoji list",
    pattern: /(?:^[ \t]*\p{Extended_Pictographic}\uFE0F?[ \t]*\S[^\n]*\n){2}^[ \t]*\p{Extended_Pictographic}\uFE0F?[ \t]*\S/mu },
  { id: "this", label: "Standalone emphasis", pattern: /(?:^|[.!?]\s+)this\.\s+\p{L}/u },
] as const;

// Original examples. Shared group IDs cap the score across translations.
// Chinese and Japanese phrases can occur without whitespace on either side.
export const TRANSLATED_GROUPS = [
  { id: "cutoff",
    es: ["mi fecha de corte de conocimiento", "mis datos de entrenamiento solo llegan hasta"],
    zh: ["我的知識截止日期是", "我的知识截止日期是", "我的訓練資料只到", "我的训练数据只到"],
    ja: ["私の知識のカットオフは", "私の学習データの最終更新は"] },
  { id: "assistant",
    es: ["como modelo de lenguaje de ia", "como asistente de inteligencia artificial"],
    zh: ["作为一个人工智能语言模型", "作為一個人工智能語言模型", "作為一個人工智慧語言模型", "作为一个ai助手", "作為一個ai助手"],
    ja: ["ai言語モデルとして", "aiアシスタントとして"] },
  { id: "draft",
    es: ["aquí tienes una versión mejorada", "aquí tienes una respuesta que puedes usar", "aquí tienes una versión más natural"],
    zh: ["以下是润色后的版本", "以下是潤色後的版本", "以下是潤飾後的版本", "这是一个可以直接发布的回复", "這是一個可以直接發佈的回覆", "以下係改寫後嘅版本"],
    ja: ["以下は推敲した文章です", "以下はそのまま使える返信例です", "以下のように書き直しました"] },
  { id: "preamble",
    es: ["con gusto te ayudo", "aquí tienes un resumen detallado"],
    zh: ["很高兴为你解答", "很高興為你解答", "以下是详细分析", "以下是詳細分析"],
    ja: ["喜んでお手伝いします", "以下に詳しく解説します"] },
  { id: "revision",
    es: ["puedo adaptar el tono", "si quieres puedo hacerlo más breve", "quieres que lo haga más informal"],
    zh: ["如果需要我还可以帮你", "如果需要我還可以幫你", "我可以帮你调整语气", "我可以幫你調整語氣", "可以再幫你改得口語啲"],
    ja: ["ご希望に合わせて調整できます", "もっとカジュアルな表現にもできます"] },
  { id: "signoff",
    es: ["espero que esto te ayude", "si tienes alguna otra pregunta"],
    zh: ["希望这对你有帮助", "希望這對你有幫助", "希望對你有所幫助", "希望幫到你"],
    ja: ["お役に立てれば幸いです", "お気軽にご質問ください"] },
  { id: "hook",
    es: ["nadie está hablando de esto", "lo que nadie te cuenta", "esto lo cambia todo"],
    zh: ["没有人告诉你的真相", "沒有人告訴你的真相", "这件事没人告诉你", "這件事沒人告訴你", "冇人會話你知"],
    ja: ["誰も教えてくれない真実", "これで全てが変わります"] },
  { id: "emphasis",
    es: ["vuelve a leer eso", "léelo otra vez"],
    zh: ["请再读一遍", "請再讀一遍", "这句话值得反复读", "這句話值得反覆讀", "記住呢句說話"],
    ja: ["もう一度読んでください", "これだけは覚えてください"] },
  { id: "engagement",
    es: ["guarda este hilo", "sígueme para más", "dale me gusta y comparte"],
    zh: ["点赞收藏加关注", "點讚收藏加關注", "记得点赞收藏", "記得點讚收藏", "記得讚好同分享", "记得转发收藏", "記得轉發收藏"],
    ja: ["保存して見返してください", "いいねとフォローをお願いします", "忘れずにブックマーク"] },
] as const;

// These patterns require a reply and its visible parent. Keep them out of
// the single-post regex loop and list them in the same settings catalogue.
export const REPLY_ECHO = {
  id: "reply_echo", label: "Opens with praise, echoes the post and asks a generic question",
} as const;
export const REPLY_STRUCTURES = [REPLY_ECHO] as const;

export const PATTERN_COUNT = PHRASE_GROUPS.reduce<number>((sum, g) => sum + g.phrases.length, STRUCTURES.length + REPLY_STRUCTURES.length)
  + TRANSLATED_GROUPS.reduce((sum, g) => sum + g.es.length + g.zh.length + g.ja.length, 0);
