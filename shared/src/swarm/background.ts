/**
 * Background corpus of high-base-rate phrasing, used to down-weight shared
 * text that is convention rather than coordination.
 *
 * The failure this exists to fix: four people independently writing "not
 * financial advice, do your own research" share almost all their text, and a
 * naive similarity measure reads that as a coordinated swarm. So does a group
 * of second-language speakers reaching for the same courtesy formula — which
 * is the demographic-bias failure mode this project exists to avoid.
 *
 * The fix is not a stoplist (binary, brittle, endless). It is soft IDF
 * weighting: shingles that are common in ordinary social text carry little
 * evidential weight, and shingles the corpus has never seen carry full weight.
 * Two replies then only cluster when what they share is *distinctive*.
 *
 * This list is a seed. The better source is measured document frequency over a
 * large sample of real replies; swap `BACKGROUND_PHRASES` for that when we have
 * the data, and nothing downstream changes.
 */
export const BACKGROUND_PHRASES: string[] = [
  // Disclaimers
  "not financial advice always do your own research before investing",
  "nfa dyor this is not financial advice",
  "do your own research before you invest in anything",
  "this is not financial advice please do your own research",
  "always do your own research and never invest more than you can afford to lose",
  // Greetings / ritual
  "gm hope everyone has a productive day ahead",
  "gm gm frens have a great day",
  "good morning everyone hope you have a wonderful day",
  "gn everyone see you tomorrow",
  // Congratulation / farewell formulas
  "congratulations wishing you all the best in what comes next",
  "congrats wishing you the best for the next chapter",
  "best of luck with whatever comes next",
  "all the best for your future endeavours",
  "sad to see you go you will be missed",
  "thank you for everything you did for the community",
  // Courtesy / second-language conventions
  "thank you so much sir for this information it is very helpful",
  "very helpful information sir thank you for sharing with us",
  "thanks for sharing this is very useful for beginners like us",
  "sir please make a video on this topic also",
  "thank you so much for the detailed explanation it helped a lot",
  "great work keep it up sir",
  "please guide me sir i am new to this",
  // Generic agreement / praise
  "this is a great post thanks for sharing",
  "great thread thanks for putting this together",
  "well said i completely agree with this",
  "could not agree more with this take",
  "this is exactly what i was thinking",
  "amazing work looking forward to more",
  "love to see it keep going",
  "underrated post more people should read this",
  // Common crypto discourse
  "bullish on this project long term",
  "wen token wen airdrop",
  "lfg to the moon",
  "early supporters will be rewarded",
  "the community here is one of the strongest",
  "team keeps building through the bear market",
  "just claimed my rewards thanks team",
  "diamond hands holding since day one",
  // Question / support formulas
  "is there a season two planned for this",
  "how do i get started with this",
  "any update on the roadmap",
  "when is the next announcement coming",
  "does this work on mobile as well",
  "i am getting an error can someone help",
];
