// Small skill lexicon used by deterministic (mock-mode) requirement and evidence matching.
// Matching is keyword based: it can show where words appear, not whether someone has a skill.

export interface Skill {
  key: string;
  label: string;
  patterns: RegExp[];
  /** Canonical spelling to suggest when the CV uses a lower-case variant. */
  canonical?: { pattern: RegExp; value: string };
  /** Broad qualities (teamwork, a degree) that a keyword can't settle: the rule-based evidence decision leaves them to the analysis. */
  soft?: true;
}

export const SKILLS: Skill[] = [
  { key: "python", label: "Python", patterns: [/\bpython\b/i], canonical: { pattern: /\bpython\b/g, value: "Python" } },
  // Specific techniques count as evidence of the broader skill (an SVM classifier is machine learning, YOLO is computer vision).
  {
    key: "machine-learning",
    label: "machine learning",
    patterns: [
      /machine learning/i, /\bML\b/, /deep learning/i, /neural network/i, /reinforcement learning/i, /\bsvms?\b/i, /support vector/i, /\bLDA\b/, /linear discriminant/i,
      /(logistic|linear) regression/i, /random forest/i, /decision trees?/i, /\bclassifiers?\b/i, /scikit-learn|sklearn/i, /k-means|clustering/i, /xgboost|gradient boost/i,
      /pytorch|tensorflow|keras/i, /naive bayes/i, /\bcnns?\b/i, /convolutional/i, /\byolo/i,
    ],
  },
  { key: "cpp", label: "C++", patterns: [/c\+\+/i, /\bcpp\b/i] },
  { key: "ros-2", label: "ROS 2", patterns: [/\bros ?2\b/i, /\bROS\b/, /robot operating system/i] },
  { key: "teamwork", label: "teamwork", patterns: [/\bteam/i, /collaborat/i, /group project/i], soft: true },
  { key: "communication", label: "communication", patterns: [/communicat/i, /\bpresent(ed|ing|ation)/i, /answered questions/i], soft: true },
  { key: "git", label: "Git", patterns: [/\bgit\b/i, /github/i, /version control/i], canonical: { pattern: /\bgithub\b/g, value: "GitHub" } },
  { key: "linux", label: "Linux", patterns: [/\blinux\b/i, /ubuntu/i], canonical: { pattern: /\blinux\b/g, value: "Linux" } },
  {
    key: "computer-vision",
    label: "computer vision",
    patterns: [/computer vision/i, /opencv/i, /image (classif|segment|recogni|process)/i, /classify .*images/i, /\byolo/i, /object detection/i, /bounding box/i, /fac(e|ial) (detection|recognition)/i],
  },
  { key: "sql", label: "SQL", patterns: [/\bsql\b/i, /postgres/i, /mysql/i], canonical: { pattern: /\bsql\b/g, value: "SQL" } },
  { key: "java", label: "Java", patterns: [/\bjava\b/i] },
  { key: "javascript", label: "JavaScript", patterns: [/javascript/i, /\btypescript\b/i, /\bnode\.?js\b/i] },
  { key: "cloud", label: "cloud platforms", patterns: [/\baws\b/i, /\bazure\b/i, /google cloud/i, /\bcloud\b/i] },
  { key: "data-analysis", label: "data analysis", patterns: [/data analy/i, /\bpandas\b/i, /\bexcel\b/i, /statistic/i] },
  { key: "testing", label: "software testing", patterns: [/\btesting\b/i, /unit test/i, /\bpytest\b/i] },
  { key: "leadership", label: "leadership", patterns: [/\blead(ership|ing)?\b/i, /\bcaptain\b/i, /\bpresident\b/i], soft: true },
  { key: "degree", label: "relevant degree", patterns: [/\bdegree\b/i, /\bBSc\b/, /\bMSc\b/, /\bBEng\b/, /\bMEng\b/, /\bBA\b/], soft: true },
];

const STOPWORDS = new Set(
  "a an and are as at be by can for from have in into is it of on or our the to with you your will we who this that their must ability able strong good excellent experience knowledge understanding familiarity skills skill related subject relevant effectively work working".split(
    " ",
  ),
);

export function skillsIn(text: string): Skill[] {
  return SKILLS.filter((s) => s.patterns.some((p) => p.test(text)));
}

export function skillByKey(key: string): Skill | undefined {
  return SKILLS.find((s) => s.key === key);
}

/** Keywords for a requirement: lexicon keys, or significant words when no lexicon term matches. */
export function keywordsFor(text: string): string[] {
  const known = skillsIn(text).map((s) => s.key);
  if (known.length) return known;
  const words = text.toLowerCase().match(/[a-z][a-z+#-]{3,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOPWORDS.has(w)))].slice(0, 4);
}

/** Does a CV block mention a keyword (lexicon key or plain word)? */
export function blockMentions(blockText: string, keyword: string): boolean {
  const skill = skillByKey(keyword);
  if (skill) return skill.patterns.some((p) => p.test(blockText));
  return blockText.toLowerCase().includes(keyword);
}

export function keywordLabel(keyword: string): string {
  return skillByKey(keyword)?.label ?? keyword;
}
