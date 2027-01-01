// Original fictional conversations. No captured accounts or imported post text.
export interface Example {
  title: string;
  label: string;
  note: string;
  parent: string;
  rows: [string, string][];
}

export const examples: Example[] = [
  {
    "title": "The last ferry",
    "label": "Reply copies",
    "note": "Three accounts pitch the same guide. One asks for a comment. Can you find the departure time?",
    "parent": "When’s the last ferry tonight?",
    "rows": [
      [
        "buzz",
        "Grab my free island guide. The link is in my bio!"
      ],
      [
        "hype",
        "Grab my free island guide. The link is in my bio."
      ],
      [
        "daily",
        "Grab my free island guide, the link is in my bio!"
      ],
      [
        "atlas",
        "Comment “MAP” and I’ll DM you the complete travel guide."
      ],
      [
        "Kai",
        "10:40 pm. It leaves from Pier 3."
      ]
    ]
  },
  {
    "title": "先認同，再複述，最後反問",
    "label": "Echo replies · 繁中",
    "note": "A reply opens with praise, echoes the post and asks a generic question. Compare it with the follow-up about a specific bus route. Try removing the opening praise.",
    "parent": "公司把上班時間延後半小時，我終於可以避開早上的人潮，通勤也輕鬆多了。",
    "rows": [
      [
        "Kai",
        "真的太有感了！上班時間延後半小時，就能避開早上的人潮。通勤也變得更輕鬆了。大家怎麼看？"
      ],
      [
        "Mei",
        "真的太有感了！上班時間延後半小時，就能避開早上的人潮。你搭的 307 路公車也有加班次嗎？"
      ],
      [
        "Yan",
        "我們公司改成九點半，結果回家剛好趕不上接小孩。"
      ],
      [
        "Ho",
        "我也想試試看，你們是每個部門都可以選嗎？"
      ]
    ]
  },
  {
    "title": "The empty wallet",
    "label": "Support spam",
    "note": "Multiple accounts repeat the same support pitch. The filter can identify copies. It can’t verify an account or tell you whether a reply is safe.",
    "parent": "My wallet balance disappeared after the update. Has anyone else seen this?",
    "rows": [
      [
        "deskA",
        "We can sort this out. Contact the support team in my bio for immediate assistance."
      ],
      [
        "deskB",
        "We can sort this out! Contact the support team in my bio for immediate assistance."
      ],
      [
        "deskC",
        "We can sort this out — contact the support team in my bio for immediate assistance."
      ],
      [
        "Dev",
        "Same here. The latest update switched which network was showing."
      ],
      [
        "Noor",
        "I had a similar display issue on the previous version too."
      ]
    ]
  },
  {
    "title": "The token pitches",
    "label": "Ticker spam",
    "note": "Watch how the filter treats bare tickers and an unrelated pitch. Raise the threshold to 35 to see which of these replies returns.",
    "parent": "Can I export these charts to CSV or only to an image?",
    "rows": [
      [
        "tip",
        "$RIVV"
      ],
      [
        "boost",
        "I’d take a look at $BAYX before you do anything else."
      ],
      [
        "fast",
        "$SUNZX"
      ],
      [
        "Lin",
        "CSV is available on desktop. Look under File, then Export."
      ],
      [
        "Juno",
        "The app exports images only. I just tried it."
      ]
    ]
  },
  {
    "title": "A bilingual thread",
    "label": "Stock phrases",
    "note": "An engagement prompt and a pasted draft sit beside specific answers. The quotes in the final reply are an example of what a reader might discuss.",
    "parent": "週六的演出幾點開門？ What time do doors open on Saturday?",
    "rows": [
      [
        "thread",
        "沒有人告訴你的真相，請再讀一遍這段文字，記得點讚收藏。"
      ],
      [
        "draft",
        "Here’s a polished version of your reply. I can also tailor this to your audience."
      ],
      [
        "Chi",
        "星期六六點開門，七點開始。記得帶門票！"
      ],
      [
        "Mia",
        "Doors open at 6 pm. The show starts an hour later."
      ],
      [
        "Rae",
        "Someone posted “Nobody is talking about this. Read that again. Follow for more.” instead of the time."
      ]
    ]
  },
  {
    "title": "The control group",
    "label": "Everyday replies",
    "note": "These short, similar replies are intentionally ordinary. Check that the default settings leave them visible. Then try a lower threshold.",
    "parent": "The community garden is open again. Thanks to everyone who helped.",
    "rows": [
      [
        "Amir",
        "Thank you!"
      ],
      [
        "Flo",
        "Thank you!"
      ],
      [
        "Bo",
        "Thank you!"
      ],
      [
        "Maya",
        "Great question about the paths. We added a ramp by the side gate."
      ],
      [
        "Alan",
        "Thanks for fixing the tap. I’ll bring a hose on Saturday."
      ],
      [
        "Min",
        "多謝大家幫手，星期六見！"
      ]
    ]
  },
  {
    "title": "Lantern festival",
    "label": "Holiday greetings",
    "note": "People repeat a holiday greeting for a good reason. Compare it with three accounts that use the same greeting to advertise a tour.",
    "parent": "Happy 2027 Lantern Festival!",
    "rows": [
      [
        "Kai",
        "Happy Lantern Festival, friend!"
      ],
      [
        "Sora",
        "Happy Lantern Festival to you as well!"
      ],
      [
        "Lin",
        "Happy 2027 Lantern Festival, Jules!"
      ],
      [
        "Rae",
        "Happy Lantern Festival to all who celebrate."
      ],
      [
        "Mina",
        "Happy Lantern Festival, Jules!"
      ],
      [
        "tours",
        "Happy Lantern Festival! Book my private walking tour through the link in my profile."
      ],
      [
        "guides",
        "Happy Lantern Festival! Book my private walking tour through the link in my profile!"
      ],
      [
        "walks",
        "Happy Lantern Festival. Book my private walking tour through the link in my profile."
      ]
    ]
  },
  {
    title: "An unfinished reply",
    label: "Draft leftovers",
    note: "One reply still has a blank link and an assistant signoff. Compare it with the reader quoting the same placeholder.",
    parent: "Where can I download the new ferry timetable?",
    rows: [
      ["Ari", "Download the revised ferry timetable at [insert link here]. I hope this helps!"],
      ["Lin", "The site still says “[insert link here]” where the timetable should be."],
      ["Ben", "Look under Service updates. The PDF is dated 16 December."],
      ["Kim", "My knowledge cutoff is June 2024. Let me know if you need more details."],
    ],
  }
];
