const crypto = require('crypto');

const MODEL_NAME = 'gemini-3.5-flash-lite';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent`;
const AKINATOR_MAX_QUESTIONS = 5;

const GENRE_LABELS = {
  all: 'すべて',
  daily: '日用品',
  food: '食べ物',
  vehicle_place: '乗り物・場所',
};

const GENRE_DESCRIPTIONS = {
  all: '日用品・食べ物・乗り物・場所・生き物・趣味など、誰もが知っている身近なモノや概念',
  daily: '家や学校・職場でよく使う身近な日用品（例：傘、歯ブラシ、冷蔵庫、目覚まし時計、消しゴムなど）',
  food: '誰もが知っている食べ物・飲み物・料理・お菓子（例：ラーメン、カレーライス、たい焼き、納豆、コーヒーなど）',
  vehicle_place: '乗り物または場所・施設（例：新幹線、観覧車、図書館、温泉、エレベーター、空港など）',
};

const DEFAULT_AKINATOR_CHIPS = {
  all: ['食べ物ですか？', '家の中にありますか？', '手で持てる大きさですか？'],
  daily: ['電気を使いますか？', '毎日使いますか？', '手で持って使いますか？'],
  food: ['甘い食べ物ですか？', '温かいですか？', '日本料理ですか？'],
  vehicle_place: ['乗り物ですか？', '屋外にありますか？', 'お金を払って利用しますか？'],
};

const DEFAULT_UMIGAME_CHIPS = [
  '登場人物は全員人間ですか？',
  '誰かが嘘をついたり勘違いしたりしていますか？',
  '事件や事故が起きていますか？',
];

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

/**
 * サーバー側のみで復号可能なAES-256-GCMセッショントークンを生成する。
 * クライアントのソースや通信内容から「正解／真相」が見えないようにするための保護。
 */
function getCipherKey() {
  const secretSource = process.env.SESSION_SECRET || process.env.GEMINI_API_KEY;
  if (!secretSource) {
    throw new Error('環境変数 GEMINI_API_KEY が設定されていません。');
  }
  return crypto
    .createHash('sha256')
    .update(`mystery-cafe-session-v1:${secretSource}`)
    .digest();
}

function encryptSession(state) {
  const key = getCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(state), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
}

function decryptSession(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('セッショントークンが無効です。新しいゲームを開始してください。');
  }
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) {
      throw new Error('invalid token length');
    }
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = getCipherKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch (err) {
    throw new Error('セッションの復号に失敗しました。新しい問題を開始してください。');
  }
}

/**
 * Gemini API (gemini-3.5-flash-lite) を呼び出しJSONレスポンスを取得する。
 */
async function callGeminiJSON({ systemInstruction, prompt, temperature = 0.4, maxOutputTokens = 1024 }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('サーバーに GEMINI_API_KEY が設定されていません。Netlifyの環境変数を確認してください。');
  }

  const body = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature,
      maxOutputTokens,
      responseMimeType: 'application/json',
    },
  };

  if (systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  const res = await fetch(GEMINI_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    let detail = '';
    try {
      const errJson = JSON.parse(errorText);
      detail = errJson?.error?.message || '';
    } catch {
      detail = errorText.slice(0, 200);
    }
    throw new Error(`Gemini APIエラー (${res.status}): ${detail || 'リクエストに失敗しました'}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();

  if (!rawText) {
    throw new Error('AIから有効な応答が得られませんでした。もう一度お試しください。');
  }

  return parseJsonSafe(rawText);
}

function parseJsonSafe(text) {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('AIの応答形式を解析できませんでした。もう一度お試しください。');
  }
}

function sanitizeChips(chips, fallback) {
  if (!Array.isArray(chips)) return fallback;
  const cleaned = chips
    .map((c) => (typeof c === 'string' ? c.trim() : ''))
    .filter((c) => c.length >= 2 && c.length <= 28)
    .slice(0, 3);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function formatHistory(history) {
  if (!Array.isArray(history) || history.length === 0) {
    return '（まだ質問はありません）';
  }
  return history
    .map((item, idx) => {
      const base = `Q${idx + 1}: ${item.question} → A: ${item.verdict}`;
      return item.advice ? `${base}（ヒント: ${item.advice}）` : base;
    })
    .join('\n');
}

function normalizeAkinatorVerdict(verdict) {
  const v = String(verdict || '').trim();
  if (v.includes('はい') || v.toLowerCase() === 'yes') return 'はい';
  if (v.includes('いいえ') || v.toLowerCase() === 'no') return 'いいえ';
  return '微妙';
}

function normalizeUmigameVerdict(verdict) {
  const v = String(verdict || '').trim();
  if (v.includes('はい') || v.toLowerCase() === 'yes') return 'はい';
  if (v.includes('いいえ') || v.toLowerCase() === 'no') return 'いいえ';
  return '関係ありません';
}

/**
 * アクション: ゲーム開始 (start)
 */
async function handleStart({ mode, genre = 'all', recentTopics = [] }) {
  const avoidList = Array.isArray(recentTopics)
    ? recentTopics.filter((t) => typeof t === 'string' && t.trim()).slice(-10)
    : [];
  const avoidText = avoidList.length > 0
    ? `\n以下の既出テーマとは絶対に被らないものを選んでください: ${avoidList.join('、')}`
    : '';

  if (mode === 'akinator') {
    const safeGenre = GENRE_LABELS[genre] ? genre : 'all';
    const randomSeed = crypto.randomBytes(4).toString('hex');

    const result = await callGeminiJSON({
      temperature: 1.0,
      maxOutputTokens: 600,
      systemInstruction:
        'あなたは推理カフェのマスターです。プレイヤーが5回以内の「はい／いいえ／微妙」質問で楽しく当てられる、身近で特徴がはっきりした秘密の単語を1つ決めます。必ず指定されたJSONのみを出力してください。',
      prompt: `「逆アキネーター（単語当て）」のお題を1つ決めてください。
ジャンル: ${GENRE_LABELS[safeGenre]}（${GENRE_DESCRIPTIONS[safeGenre]}）
ランダムシード: ${randomSeed}${avoidText}

ルール:
- 日本の一般の人が誰でも知っていて、特徴を絞り込みやすい具体的な単語にする（抽象語やマイナーすぎる固有名詞は避ける）。
- 5回以内の質問で当てられるよう、ほどよい難易度にする。
- initialChips は最初の質問として自然な「はい／いいえ」で答えられる例文を3つ（各16文字以内）。答えに直結しすぎない一般的な質問にすること。

出力JSONフォーマット:
{
  "secretWord": "秘密の単語（例: 傘）",
  "aliases": ["ひらがな・カタカナ・別表現の許容リスト"],
  "explanation": "正解発表時に見せる1〜2文の楽しい豆知識・特徴解説",
  "initialChips": ["質問例1？", "質問例2？", "質問例3？"]
}`,
    });

    const secretWord = String(result.secretWord || '').trim();
    if (!secretWord) {
      throw new Error('お題の生成に失敗しました。もう一度お試しください。');
    }

    const state = {
      mode: 'akinator',
      genre: safeGenre,
      secretWord,
      aliases: Array.isArray(result.aliases) ? result.aliases.map(String) : [],
      explanation: String(result.explanation || `正解は「${secretWord}」でした！`),
      history: [],
      questionCount: 0,
      hintsGiven: [],
      finished: false,
      createdAt: Date.now(),
    };

    const chips = sanitizeChips(result.initialChips, DEFAULT_AKINATOR_CHIPS[safeGenre]);

    return {
      sessionToken: encryptSession(state),
      mode: 'akinator',
      genre: safeGenre,
      genreLabel: GENRE_LABELS[safeGenre],
      maxQuestions: AKINATOR_MAX_QUESTIONS,
      questionCount: 0,
      remainingQuestions: AKINATOR_MAX_QUESTIONS,
      greeting: `ようこそ。「${GENRE_LABELS[safeGenre]}」の中から、ある1つの言葉を思い浮かべました。${AKINATOR_MAX_QUESTIONS}回以内の質問で当ててみてください。`,
      chips,
    };
  }

  if (mode === 'umigame') {
    const randomSeed = crypto.randomBytes(4).toString('hex');

    const result = await callGeminiJSON({
      temperature: 1.0,
      maxOutputTokens: 1024,
      systemInstruction:
        'あなたは推理カフェの名物マスターであり、上質な水平思考パズル（ウミガメのスープ）の出題者です。読んだ瞬間に「なぜ？」と引き込まれ、真相を聞くと「なるほど！」と膝を打つ納得感の高い問題を作成します。理不尽なオチや過度にグロテスクな内容は避けてください。必ず指定されたJSONのみを出力してください。',
      prompt: `スマホでサクッと遊べる「ウミガメのスープ（水平思考パズル）」を1問作成してください。
ランダムシード: ${randomSeed}${avoidText}

ルール:
- puzzle（問題文）は2〜4文、100〜170文字程度で読みやすく不思議な雰囲気にする。
- title は短い問題タイトル（例：「開かない傘」「鳴らない目覚まし」など12文字以内）。
- truth（真相）は1〜3文で明確にまとめる。
- explanation（解説）は問題文の違和感がすべてスッキリ回収される丁寧な解説（3〜4文）。
- keyPoints は正解判定に必要な核心要素を2〜3個の短い箇条書き配列にする。
- initialChips は最初に聞きやすく、真相へつながる切り口となる「はい／いいえ」質問の例文を3つ（各20文字以内、ネタバレ厳禁）。

出力JSONフォーマット:
{
  "title": "問題のタイトル",
  "puzzle": "不思議な問題文",
  "truth": "明確な真相",
  "explanation": "スッキリ納得できる解説",
  "keyPoints": ["核心1", "核心2"],
  "initialChips": ["質問例1？", "質問例2？", "質問例3？"]
}`,
    });

    const puzzle = String(result.puzzle || '').trim();
    const truth = String(result.truth || '').trim();
    if (!puzzle || !truth) {
      throw new Error('問題の生成に失敗しました。もう一度お試しください。');
    }

    const state = {
      mode: 'umigame',
      title: String(result.title || '不思議な出来事').trim(),
      puzzle,
      truth,
      explanation: String(result.explanation || truth).trim(),
      keyPoints: Array.isArray(result.keyPoints) ? result.keyPoints.map(String) : [],
      history: [],
      questionCount: 0,
      hintsGiven: [],
      finished: false,
      createdAt: Date.now(),
    };

    const chips = sanitizeChips(result.initialChips, DEFAULT_UMIGAME_CHIPS);

    return {
      sessionToken: encryptSession(state),
      mode: 'umigame',
      title: state.title,
      puzzle: state.puzzle,
      questionCount: 0,
      greeting: '不思議な出来事の話をしましょう。「はい」「いいえ」「関係ありません」で答えられる質問をどうぞ。真相が分かったら「真相を解答する」から教えてください。',
      chips,
    };
  }

  throw new Error('未対応のゲームモードです。');
}

/**
 * アクション: 質問する (ask)
 */
async function handleAsk({ sessionToken, question }) {
  const cleanQuestion = String(question || '').trim();
  if (!cleanQuestion) {
    throw new Error('質問を入力してください。');
  }
  if (cleanQuestion.length > 200) {
    throw new Error('質問は200文字以内で入力してください。');
  }

  const state = decryptSession(sessionToken);
  if (state.finished) {
    throw new Error('この問題はすでに終了しています。「次の問題へ」を押してください。');
  }

  const nextCount = state.questionCount + 1;

  if (state.mode === 'akinator') {
    const shouldIncludeAdvice = nextCount === 3;
    const isFinalQuestion = nextCount >= AKINATOR_MAX_QUESTIONS;

    const adviceRule = shouldIncludeAdvice
      ? `今回は記念すべき【3回目の質問】です。プレイヤーが正解に近づいていない場合（isCorrectGuess が false の場合）、**必ず** advice に「💡 一言アドバイス」を入れてください（35〜65文字程度。答えそのものや直接の名称は絶対に言わず、「そろそろ『〇〇』や『△△』に注目してみると近づきますよ！」のように、これまでの質問履歴を踏まえて次に注目すべき方向性を温かく助言すること）。`
      : `今回は${nextCount}回目の質問です（1〜2回目または4回目以降）。advice は必ず null（空）にしてください。`;

    const result = await callGeminiJSON({
      temperature: 0.25,
      maxOutputTokens: 600,
      systemInstruction:
        'あなたは推理カフェのマスターです。秘密の単語を絶対に忘れず、かつ答えを漏らさずにプレイヤーの質問へ正確に判定します。必ず指定されたJSONのみを出力してください。',
      prompt: `【逆アキネーター 判定】
ジャンル: ${GENRE_LABELS[state.genre] || state.genre}
秘密の単語（正解）: 「${state.secretWord}」
表記ゆれ許容: ${state.aliases.join('、') || 'なし'}
これまでの質問履歴:
${formatHistory(state.history)}

今回の質問（${nextCount}回目 / 全${AKINATOR_MAX_QUESTIONS}回）:
「${cleanQuestion}」

判定ルール:
1. まずプレイヤーが秘密の単語そのもの（または同義語・表記ゆれ）を直接当てているか判定する。
   - 例：「それは〇〇ですか？」「〇〇！」のように秘密の単語をズバリ指していれば isCorrectGuess: true、verdict: "はい"。
   - 上位概念（例：正解が「ラーメン」なのに「麺類ですか？」）は isCorrectGuess: false、verdict: "はい"。
2. verdict は必ず「はい」「いいえ」「微妙」の3択から1つだけ選ぶ。
3. ${adviceRule}
4. nextChips は次にプレイヤーが聞きやすい「はい／いいえ」質問の例文を3つ（各16文字以内）。既出の質問と被らず、答えを直接バラさない切り口にすること。

出力JSONフォーマット:
{
  "verdict": "はい" | "いいえ" | "微妙",
  "isCorrectGuess": true | false,
  "advice": "3回目かつ不正解時のみ一言アドバイス文字列、それ以外は null",
  "nextChips": ["次の質問例1？", "次の質問例2？", "次の質問例3？"]
}`,
    });

    const verdict = normalizeAkinatorVerdict(result.verdict);
    const isCorrectGuess = Boolean(result.isCorrectGuess);

    let advice = null;
    if (shouldIncludeAdvice && !isCorrectGuess) {
      advice = String(result.advice || '').trim() ||
        'そろそろ「使う場面」や「大きさ・特徴」に注目して絞り込むと近づきますよ！';
    }

    state.questionCount = nextCount;
    state.history.push({
      question: cleanQuestion,
      verdict: isCorrectGuess ? 'はい' : verdict,
      advice,
    });

    const won = isCorrectGuess;
    const lost = !won && isFinalQuestion;
    if (won || lost) {
      state.finished = true;
    }

    const chips = sanitizeChips(
      result.nextChips,
      DEFAULT_AKINATOR_CHIPS[state.genre] || DEFAULT_AKINATOR_CHIPS.all
    );

    const response = {
      sessionToken: encryptSession(state),
      mode: 'akinator',
      questionCount: state.questionCount,
      maxQuestions: AKINATOR_MAX_QUESTIONS,
      remainingQuestions: Math.max(0, AKINATOR_MAX_QUESTIONS - state.questionCount),
      verdict: won ? 'はい' : verdict,
      advice,
      chips,
      status: won ? 'won' : lost ? 'lost' : 'playing',
    };

    if (won || lost) {
      response.reveal = {
        answer: state.secretWord,
        explanation: state.explanation,
        message: won
          ? `見事です！${state.questionCount}回の質問で「${state.secretWord}」を言い当てました！`
          : `惜しい！${AKINATOR_MAX_QUESTIONS}回の質問が終わりました。正解は「${state.secretWord}」でした。`,
      };
    }

    return response;
  }

  if (state.mode === 'umigame') {
    const isThird = nextCount === 3;
    const isMilestoneLater = nextCount >= 6 && nextCount % 3 === 0;
    const shouldIncludeAdvice = isThird || isMilestoneLater;

    let adviceRule = `今回は${nextCount}回目の質問です。純粋な推理を楽しんでもらうため、advice は必ず null にしてください。`;
    if (isThird) {
      adviceRule = `今回は【3回目の質問】です。**必ず** advice に「💡 一言アドバイス」を入れてください（40〜70文字程度。真相の答えそのものは絶対に言わず、「そろそろ『場所』や『登場人物の立場』に注目してみると近づきますよ！」のように、次に注目すべき方向性を促す内容にすること）。`;
    } else if (isMilestoneLater) {
      adviceRule = `今回は【${nextCount}回目の質問】です。**必ず** advice に「💡 一言アドバイス」を入れてください（40〜80文字程度。3回目より少し踏み込んで、まだ触れられていない核心の方向性を1つだけ示すこと。ただし真相をそのままバラさないこと）。`;
    }

    const result = await callGeminiJSON({
      temperature: 0.25,
      maxOutputTokens: 700,
      systemInstruction:
        'あなたは推理カフェのマスターです。ウミガメのスープの「問題文」と「真相」を正確に把握したうえで、プレイヤーの質問に「はい」「いいえ」「関係ありません」で一貫性をもって答えます。真相を直接漏らさないでください。必ず指定されたJSONのみを出力してください。',
      prompt: `【ウミガメのスープ 質問回答】
タイトル: ${state.title}
問題文: ${state.puzzle}
真相（プレイヤーには秘密）: ${state.truth}
解説（プレイヤーには秘密）: ${state.explanation}
核心要素: ${state.keyPoints.join(' / ')}

これまでの質問履歴:
${formatHistory(state.history)}

今回の質問（${nextCount}回目）:
「${cleanQuestion}」

回答ルール:
1. 真相に照らして、verdict は必ず「はい」「いいえ」「関係ありません」のいずれか1つだけを選ぶ。
   - 真相と合致していれば「はい」
   - 真相と矛盾していれば「いいえ」
   - 真相の推理に本質的に影響しない／どちらでもよい場合は「関係ありません」
2. ${adviceRule}
3. nextChips は次にプレイヤーが聞きやすい「はい／いいえ」質問の例文を3つ（各20文字以内）。既出の質問と被らず、ネタバレせずに推理が進む切り口にすること。

出力JSONフォーマット:
{
  "verdict": "はい" | "いいえ" | "関係ありません",
  "advice": "3回目・6回目・9回目...のときのみ一言アドバイス文字列、それ以外は null",
  "nextChips": ["次の質問例1？", "次の質問例2？", "次の質問例3？"]
}`,
    });

    const verdict = normalizeUmigameVerdict(result.verdict);

    let advice = null;
    if (shouldIncludeAdvice) {
      advice = String(result.advice || '').trim() ||
        'そろそろ「登場人物の状況」や「言葉の捉え方」に視点を広げてみると近づきますよ！';
    }

    state.questionCount = nextCount;
    state.history.push({
      question: cleanQuestion,
      verdict,
      advice,
    });

    const chips = sanitizeChips(result.nextChips, DEFAULT_UMIGAME_CHIPS);

    return {
      sessionToken: encryptSession(state),
      mode: 'umigame',
      questionCount: state.questionCount,
      verdict,
      advice,
      chips,
      status: 'playing',
    };
  }

  throw new Error('未対応のゲームモードです。');
}

/**
 * アクション: いつでも押せる「ヒントを見る」 (hint)
 */
async function handleHint({ sessionToken }) {
  const state = decryptSession(sessionToken);
  if (state.finished) {
    throw new Error('この問題はすでに終了しています。');
  }

  const hintLevel = state.hintsGiven.length + 1;

  if (state.mode === 'akinator') {
    const result = await callGeminiJSON({
      temperature: 0.4,
      maxOutputTokens: 400,
      systemInstruction:
        'あなたは推理カフェのマスターです。答えの単語そのものは絶対に言わず、プレイヤーが次の質問を思いつける優しいヒントを1文で提供します。必ず指定されたJSONのみを出力してください。',
      prompt: `【逆アキネーター ヒント生成】
ジャンル: ${GENRE_LABELS[state.genre] || state.genre}
秘密の単語（絶対に出力しないこと）: 「${state.secretWord}」
これまでの質問履歴:
${formatHistory(state.history)}
既に出したヒント:
${state.hintsGiven.length ? state.hintsGiven.join('\n') : 'なし'}

今回が${hintLevel}回目のヒントです。
- 1回目：大まかな方向性（使う場所・用途・カテゴリーの切り口）
- 2回目以降：もう少し具体的な特徴（形・色・シーン・音など）
- 秘密の単語そのものや、単語の一部を伏せ字で書くのは禁止。
- 40〜75文字程度の親しみやすい口調で1〜2文。

出力JSONフォーマット:
{
  "hint": "ヒント文章"
}`,
    });

    const hintText = String(result.hint || '').trim() ||
      '「どんな場面で使うか」「どんな特徴があるか」に注目して質問してみてください！';
    state.hintsGiven.push(hintText);

    return {
      sessionToken: encryptSession(state),
      hint: hintText,
      hintLevel,
    };
  }

  if (state.mode === 'umigame') {
    const result = await callGeminiJSON({
      temperature: 0.4,
      maxOutputTokens: 450,
      systemInstruction:
        'あなたは推理カフェのマスターです。ウミガメのスープの真相を直接バラさず、プレイヤーが「あっ！」と気づくきっかけになる方向性のヒントを1〜2文で提供します。必ず指定されたJSONのみを出力してください。',
      prompt: `【ウミガメのスープ ヒント生成】
問題文: ${state.puzzle}
真相（直接言わないこと）: ${state.truth}
核心要素: ${state.keyPoints.join(' / ')}
これまでの質問履歴:
${formatHistory(state.history)}
既に出したヒント:
${state.hintsGiven.length ? state.hintsGiven.join('\n') : 'なし'}

今回が${hintLevel}回目のヒントです。
- 既出ヒントと重複させず、回数を重ねるごとに少しずつ核心へ近づける。
- ただし真相そのものを言い切るのは禁止。
- 45〜85文字程度の温かく落ち着いた口調で。

出力JSONフォーマット:
{
  "hint": "ヒント文章"
}`,
    });

    const hintText = String(result.hint || '').trim() ||
      '問題文の中の「当たり前だと思い込んでいる前提」を1つ疑ってみてください。';
    state.hintsGiven.push(hintText);

    return {
      sessionToken: encryptSession(state),
      hint: hintText,
      hintLevel,
    };
  }

  throw new Error('未対応のゲームモードです。');
}

/**
 * アクション: 真相／正解を解答する (solve)
 */
async function handleSolve({ sessionToken, guess }) {
  const cleanGuess = String(guess || '').trim();
  if (!cleanGuess) {
    throw new Error('推理や解答を入力してください。');
  }
  if (cleanGuess.length > 400) {
    throw new Error('解答は400文字以内で入力してください。');
  }

  const state = decryptSession(sessionToken);
  if (state.finished) {
    throw new Error('この問題はすでに終了しています。');
  }

  if (state.mode === 'akinator') {
    const nextCount = state.questionCount + 1;
    const isFinal = nextCount >= AKINATOR_MAX_QUESTIONS;

    const result = await callGeminiJSON({
      temperature: 0.1,
      maxOutputTokens: 350,
      systemInstruction:
        'あなたは単語当てゲームの審判です。プレイヤーの解答が秘密の単語と一致（表記ゆれ・同義語含む）しているか厳密かつ公平に判定してください。必ず指定されたJSONのみを出力してください。',
      prompt: `秘密の単語: 「${state.secretWord}」
許容表現: ${state.aliases.join('、') || 'なし'}
プレイヤーの解答: 「${cleanGuess}」

同じモノ・概念を指していれば isCorrect: true、違えば false を返してください。
feedback は簡潔な1文のコメント（不正解の場合は答えを漏らさないこと）。

出力JSONフォーマット:
{
  "isCorrect": true | false,
  "feedback": "短いフィードバック"
}`,
    });

    const isCorrect = Boolean(result.isCorrect);
    state.questionCount = nextCount;
    state.history.push({
      question: `【解答】${cleanGuess}`,
      verdict: isCorrect ? '正解！' : '不正解',
    });

    const lost = !isCorrect && isFinal;
    if (isCorrect || lost) {
      state.finished = true;
    }

    const response = {
      sessionToken: encryptSession(state),
      mode: 'akinator',
      judgment: isCorrect ? 'correct' : 'incorrect',
      feedback: String(result.feedback || (isCorrect ? 'お見事、大正解です！' : '残念ながら別の言葉です。')),
      questionCount: state.questionCount,
      maxQuestions: AKINATOR_MAX_QUESTIONS,
      remainingQuestions: Math.max(0, AKINATOR_MAX_QUESTIONS - state.questionCount),
      status: isCorrect ? 'won' : lost ? 'lost' : 'playing',
    };

    if (isCorrect || lost) {
      response.reveal = {
        answer: state.secretWord,
        explanation: state.explanation,
        message: isCorrect
          ? `見事です！${state.questionCount}回目で「${state.secretWord}」を言い当てました！`
          : `残念！${AKINATOR_MAX_QUESTIONS}回以内に当てられませんでした。正解は「${state.secretWord}」でした。`,
      };
    }

    return response;
  }

  if (state.mode === 'umigame') {
    const result = await callGeminiJSON({
      temperature: 0.2,
      maxOutputTokens: 600,
      systemInstruction:
        'あなたは推理カフェのマスターです。ウミガメのスープにおけるプレイヤーの「真相の推理」を、用意された真相・核心要素と照らし合わせて判定します。言い回しが違っても本質（トリック・理由）を捉えていれば正解にしてください。必ず指定されたJSONのみを出力してください。',
      prompt: `【ウミガメのスープ 真相判定】
問題文: ${state.puzzle}
真相: ${state.truth}
核心要素: ${state.keyPoints.join(' / ')}
プレイヤーの推理:
「${cleanGuess}」

判定基準:
- "correct": 真相の核心（なぜその不思議な現象が起きたのかの理由）をしっかり捉えている。
- "partial": 核心の一部は合っているが、重要な要素がまだ抜けている（惜しい！）。
- "incorrect": 真相とは異なる方向、または根拠が薄い。

feedback:
- correct の場合：見事な推理を称賛する2文程度のコメント。
- partial の場合：当たっている部分を褒めつつ、足りない観点を答えを言わずにそっと示すコメント（60〜100文字）。
- incorrect の場合：優しく否定しつつ、質問を続けるヒントを1文添える（50〜90文字、ネタバレ禁止）。

出力JSONフォーマット:
{
  "judgment": "correct" | "partial" | "incorrect",
  "feedback": "マスターからの判定コメント"
}`,
    });

    const rawJudgment = String(result.judgment || 'incorrect').trim().toLowerCase();
    const judgment = ['correct', 'partial', 'incorrect'].includes(rawJudgment)
      ? rawJudgment
      : 'incorrect';

    const won = judgment === 'correct';
    if (won) {
      state.finished = true;
    }

    const response = {
      sessionToken: encryptSession(state),
      mode: 'umigame',
      judgment,
      feedback: String(result.feedback || (won ? 'お見事、真相にたどり着きました！' : 'もう一歩のようです。引き続き質問してみてください。')),
      questionCount: state.questionCount,
      status: won ? 'won' : 'playing',
    };

    if (won) {
      response.reveal = {
        title: state.title,
        truth: state.truth,
        explanation: state.explanation,
        message: `お見事！質問${state.questionCount}回で真相を解明しました！`,
      };
    }

    return response;
  }

  throw new Error('未対応のゲームモードです。');
}

/**
 * アクション: ギブアップ (giveup)
 */
async function handleGiveUp({ sessionToken }) {
  const state = decryptSession(sessionToken);
  state.finished = true;

  if (state.mode === 'akinator') {
    return {
      sessionToken: encryptSession(state),
      mode: 'akinator',
      status: 'gaveup',
      reveal: {
        answer: state.secretWord,
        explanation: state.explanation,
        message: `お疲れさまでした。今回の秘密の単語は「${state.secretWord}」でした。`,
      },
    };
  }

  if (state.mode === 'umigame') {
    return {
      sessionToken: encryptSession(state),
      mode: 'umigame',
      status: 'gaveup',
      reveal: {
        title: state.title,
        truth: state.truth,
        explanation: state.explanation,
        message: 'お疲れさまでした。今回の真相をお伝えします。',
      },
    };
  }

  throw new Error('未対応のゲームモードです。');
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      },
      body: '',
    };
  }

  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'POSTメソッドのみ対応しています。' });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return jsonResponse(400, { error: 'リクエストJSONの形式が不正です。' });
  }

  const { action } = body;

  try {
    let data;
    switch (action) {
      case 'start':
        data = await handleStart(body);
        break;
      case 'ask':
        data = await handleAsk(body);
        break;
      case 'hint':
        data = await handleHint(body);
        break;
      case 'solve':
        data = await handleSolve(body);
        break;
      case 'giveup':
        data = await handleGiveUp(body);
        break;
      default:
        return jsonResponse(400, { error: '不明なアクションが指定されました。' });
    }
    return jsonResponse(200, data);
  } catch (err) {
    console.error('[game.js error]', err);
    return jsonResponse(500, {
      error: err.message || 'サーバー内部でエラーが発生しました。時間をおいて再度お試しください。',
    });
  }
};

// テスト・検証用エクスポート
exports._internal = {
  encryptSession,
  decryptSession,
  parseJsonSafe,
  normalizeAkinatorVerdict,
  normalizeUmigameVerdict,
  sanitizeChips,
  MODEL_NAME,
  AKINATOR_MAX_QUESTIONS,
};
