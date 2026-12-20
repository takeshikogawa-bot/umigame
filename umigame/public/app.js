(() => {
  const API_URL = '/api/game';

  const state = {
    selectedMode: 'akinator',
    selectedGenre: 'all',
    sessionToken: null,
    mode: null,
    genre: 'all',
    genreLabel: 'すべて',
    maxQuestions: 5,
    questionCount: 0,
    remainingQuestions: 5,
    finished: false,
    busy: false,
    recentTopics: [],
  };

  // DOM 要素
  const el = {
    homeScreen: document.getElementById('home-screen'),
    gameScreen: document.getElementById('game-screen'),
    modeCards: document.querySelectorAll('.mode-card'),
    genreChips: document.querySelectorAll('.genre-chip'),
    startGameBtn: document.getElementById('start-game-btn'),

    backHomeBtn: document.getElementById('back-home-btn'),
    headerModeTitle: document.getElementById('header-mode-title'),
    headerModeSub: document.getElementById('header-mode-sub'),
    counterBadge: document.getElementById('counter-badge'),

    akinatorProgress: document.getElementById('akinator-progress'),
    chanceDots: document.getElementById('chance-dots'),
    puzzleCard: document.getElementById('puzzle-card'),
    togglePuzzleBtn: document.getElementById('toggle-puzzle-btn'),
    puzzleTitleText: document.getElementById('puzzle-title-text'),
    puzzleText: document.getElementById('puzzle-text'),

    chatLog: document.getElementById('chat-log'),
    activeControls: document.getElementById('active-controls'),
    finishedControls: document.getElementById('finished-controls'),

    hintBtn: document.getElementById('hint-btn'),
    solveBtn: document.getElementById('solve-btn'),
    solveBtnLabel: document.getElementById('solve-btn-label'),
    giveupBtn: document.getElementById('giveup-btn'),

    exampleChipsWrap: document.getElementById('example-chips-wrap'),
    exampleChips: document.getElementById('example-chips'),
    questionForm: document.getElementById('question-form'),
    questionInput: document.getElementById('question-input'),
    sendBtn: document.getElementById('send-btn'),

    nextProblemBtn: document.getElementById('next-problem-btn'),
    returnHomeBtn: document.getElementById('return-home-btn'),

    solveModal: document.getElementById('solve-modal'),
    solveModalTitle: document.getElementById('solve-modal-title'),
    solveModalNote: document.getElementById('solve-modal-note'),
    solveForm: document.getElementById('solve-form'),
    solveTextarea: document.getElementById('solve-textarea'),
    closeSolveModal: document.getElementById('close-solve-modal'),
    cancelSolveBtn: document.getElementById('cancel-solve-btn'),
    submitSolveBtn: document.getElementById('submit-solve-btn'),

    giveupModal: document.getElementById('giveup-modal'),
    closeGiveupModal: document.getElementById('close-giveup-modal'),
    cancelGiveupBtn: document.getElementById('cancel-giveup-btn'),
    confirmGiveupBtn: document.getElementById('confirm-giveup-btn'),

    toast: document.getElementById('toast'),
  };

  let toastTimer = null;

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 3600);
  }

  async function callApi(payload) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `通信エラーが発生しました (${res.status})`);
    }
    return data;
  }

  function setBusy(isBusy) {
    state.busy = isBusy;
    el.startGameBtn.disabled = isBusy;
    el.sendBtn.disabled = isBusy;
    el.hintBtn.disabled = isBusy;
    el.solveBtn.disabled = isBusy;
    el.giveupBtn.disabled = isBusy;
    el.nextProblemBtn.disabled = isBusy;
    el.submitSolveBtn.disabled = isBusy;
    el.confirmGiveupBtn.disabled = isBusy;
    el.exampleChips.querySelectorAll('button').forEach((btn) => {
      btn.disabled = isBusy;
    });
  }

  function scrollChatToBottom() {
    requestAnimationFrame(() => {
      el.chatLog.scrollTop = el.chatLog.scrollHeight;
    });
  }

  function switchScreen(name) {
    if (name === 'game') {
      el.homeScreen.hidden = true;
      el.gameScreen.hidden = false;
    } else {
      el.gameScreen.hidden = true;
      el.homeScreen.hidden = false;
    }
  }

  function updateHeaderAndProgress() {
    if (state.mode === 'akinator') {
      el.headerModeTitle.textContent = '逆アキネーター';
      el.headerModeSub.textContent = `ジャンル：${state.genreLabel}`;
      el.counterBadge.textContent = `残り ${state.remainingQuestions}回`;
      el.counterBadge.classList.toggle('urgent', state.remainingQuestions <= 1 && !state.finished);

      el.akinatorProgress.hidden = false;
      el.puzzleCard.hidden = true;
      el.solveBtnLabel.textContent = 'ズバリ答える';
      el.questionInput.placeholder = '質問、または単語をそのまま入力…';

      el.chanceDots.innerHTML = '';
      for (let i = 0; i < state.maxQuestions; i++) {
        const dot = document.createElement('span');
        dot.className = 'chance-dot' + (i < state.questionCount ? ' used' : '');
        el.chanceDots.appendChild(dot);
      }
    } else {
      el.headerModeTitle.textContent = 'ウミガメのスープ';
      el.headerModeSub.textContent = '水平思考パズル';
      el.counterBadge.textContent = `質問 ${state.questionCount}回`;
      el.counterBadge.classList.remove('urgent');

      el.akinatorProgress.hidden = true;
      el.puzzleCard.hidden = false;
      el.solveBtnLabel.textContent = '真相を解答する';
      el.questionInput.placeholder = 'はい／いいえで答えられる質問を入力…';
    }
  }

  function renderChips(chips) {
    el.exampleChips.innerHTML = '';
    if (!Array.isArray(chips) || chips.length === 0 || state.finished) {
      el.exampleChipsWrap.hidden = true;
      return;
    }
    el.exampleChipsWrap.hidden = false;
    chips.slice(0, 3).forEach((text) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'example-chip';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        if (!state.busy && !state.finished) {
          submitQuestion(text);
        }
      });
      el.exampleChips.appendChild(btn);
    });
  }

  function setFinishedUI(finished) {
    state.finished = finished;
    el.activeControls.hidden = finished;
    el.finishedControls.hidden = !finished;
  }

  /* ==================== チャット要素描画 ==================== */
  function appendMasterMessage(text) {
    const row = document.createElement('div');
    row.className = 'msg-row ai';

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = '☕ マスター';

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = text;

    row.append(meta, bubble);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function appendUserMessage(text, label = null) {
    const row = document.createElement('div');
    row.className = 'msg-row user';

    if (label) {
      const meta = document.createElement('div');
      meta.className = 'msg-meta';
      meta.textContent = label;
      row.appendChild(meta);
    }

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = text;

    row.appendChild(bubble);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function appendVerdictMessage(verdict, advice, questionNum) {
    const row = document.createElement('div');
    row.className = 'msg-row ai';

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = `☕ マスター（Q${questionNum}への回答）`;

    const badge = document.createElement('div');
    let cls = 'verdict-neutral';
    let icon = '🤔';
    if (verdict === 'はい') {
      cls = 'verdict-yes';
      icon = '⭕';
    } else if (verdict === 'いいえ') {
      cls = 'verdict-no';
      icon = '❌';
    }
    badge.className = `verdict-bubble ${cls}`;
    badge.textContent = `${icon} ${verdict}`;

    row.append(meta, badge);

    // 3回目（またはウミガメの6回目以降など）の一言アドバイス
    if (advice) {
      const card = document.createElement('div');
      card.className = 'advice-card';

      const head = document.createElement('div');
      head.className = 'advice-head';
      head.textContent = '💡 一言アドバイス';

      const body = document.createElement('p');
      body.className = 'advice-body';
      body.textContent = advice;

      card.append(head, body);
      row.appendChild(card);
    }

    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function appendHintMessage(hintText, hintLevel) {
    const row = document.createElement('div');
    row.className = 'msg-row full';

    const card = document.createElement('div');
    card.className = 'advice-card';

    const head = document.createElement('div');
    head.className = 'advice-head';
    head.textContent = `💡 マスターのヒント #${hintLevel}`;

    const body = document.createElement('p');
    body.className = 'advice-body';
    body.textContent = hintText;

    card.append(head, body);
    row.appendChild(card);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function appendJudgmentFeedback(judgment, feedback) {
    const row = document.createElement('div');
    row.className = 'msg-row full';

    const card = document.createElement('div');
    card.className = `judge-card ${judgment}`;

    const badge = document.createElement('div');
    badge.className = 'judge-badge';
    badge.textContent = judgment === 'partial' ? '✨ 惜しい！あと少し' : '🔎 もう少し推理してみよう';

    const text = document.createElement('p');
    text.className = 'judge-text';
    text.textContent = feedback;

    card.append(badge, text);
    row.appendChild(card);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function appendResultCard(status, reveal) {
    if (!reveal) return;
    const row = document.createElement('div');
    row.className = 'msg-row full';

    const card = document.createElement('div');
    card.className = `result-card ${status}`;

    const banner = document.createElement('h3');
    banner.className = 'result-banner';
    if (status === 'won') {
      banner.textContent = '🎉 推理クリア！';
    } else if (status === 'lost') {
      banner.textContent = '⌛ タイムアップ';
    } else {
      banner.textContent = '📖 正解・真相の解説';
    }

    const msg = document.createElement('p');
    msg.className = 'result-message';
    msg.textContent = reveal.message || '';

    card.append(banner, msg);

    if (state.mode === 'akinator') {
      const ansBox = document.createElement('div');
      ansBox.className = 'result-box';
      ansBox.innerHTML = '<div class="result-box-label">秘密の単語</div>';
      const word = document.createElement('p');
      word.className = 'result-answer-word';
      word.textContent = reveal.answer || '';
      ansBox.appendChild(word);
      card.appendChild(ansBox);

      if (reveal.explanation) {
        const expBox = document.createElement('div');
        expBox.className = 'result-box';
        expBox.innerHTML = '<div class="result-box-label">ひとくち解説</div>';
        const exp = document.createElement('p');
        exp.className = 'result-box-text';
        exp.textContent = reveal.explanation;
        expBox.appendChild(exp);
        card.appendChild(expBox);
      }

      if (reveal.answer) {
        rememberTopic(reveal.answer);
      }
    } else {
      if (reveal.truth) {
        const truthBox = document.createElement('div');
        truthBox.className = 'result-box';
        truthBox.innerHTML = '<div class="result-box-label">真相</div>';
        const truthText = document.createElement('p');
        truthText.className = 'result-box-text';
        truthText.textContent = reveal.truth;
        truthBox.appendChild(truthText);
        card.appendChild(truthBox);
      }

      if (reveal.explanation) {
        const expBox = document.createElement('div');
        expBox.className = 'result-box';
        expBox.innerHTML = '<div class="result-box-label">詳しい解説</div>';
        const expText = document.createElement('p');
        expText.className = 'result-box-text';
        expText.textContent = reveal.explanation;
        expBox.appendChild(expText);
        card.appendChild(expBox);
      }

      if (reveal.title) {
        rememberTopic(reveal.title);
      }
    }

    row.appendChild(card);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function showTypingIndicator(label = 'マスターが考えています') {
    removeTypingIndicator();
    const row = document.createElement('div');
    row.className = 'msg-row ai';
    row.id = 'typing-indicator';

    const bubble = document.createElement('div');
    bubble.className = 'typing-bubble';

    const textSpan = document.createElement('span');
    textSpan.textContent = label;

    const dots = document.createElement('span');
    dots.className = 'typing-dots';
    dots.append(
      document.createElement('span'),
      document.createElement('span'),
      document.createElement('span')
    );

    bubble.append(textSpan, dots);

    row.appendChild(bubble);
    el.chatLog.appendChild(row);
    scrollChatToBottom();
  }

  function removeTypingIndicator() {
    const existing = document.getElementById('typing-indicator');
    if (existing) existing.remove();
  }

  function rememberTopic(topic) {
    if (!topic) return;
    if (!state.recentTopics.includes(topic)) {
      state.recentTopics.push(topic);
      if (state.recentTopics.length > 10) {
        state.recentTopics.shift();
      }
    }
  }

  /* ==================== ゲームフロー ==================== */
  async function startNewGame(mode, genre) {
    if (state.busy) return;
    setBusy(true);

    state.mode = mode;
    state.genre = genre;
    state.sessionToken = null;
    state.questionCount = 0;
    state.remainingQuestions = state.maxQuestions;
    state.finished = false;

    el.chatLog.innerHTML = '';
    el.exampleChips.innerHTML = '';
    el.exampleChipsWrap.hidden = true;
    el.puzzleCard.classList.remove('collapsed');
    el.togglePuzzleBtn.setAttribute('aria-expanded', 'true');
    setFinishedUI(false);
    updateHeaderAndProgress();
    switchScreen('game');

    showTypingIndicator(
      mode === 'akinator' ? '秘密の単語を考えています' : '不思議な問題を用意しています'
    );

    try {
      const data = await callApi({
        action: 'start',
        mode,
        genre,
        recentTopics: state.recentTopics,
      });

      removeTypingIndicator();
      state.sessionToken = data.sessionToken;
      state.questionCount = data.questionCount || 0;
      state.maxQuestions = data.maxQuestions || 5;
      state.remainingQuestions = data.remainingQuestions ?? state.maxQuestions;
      state.genreLabel = data.genreLabel || 'すべて';

      if (mode === 'umigame') {
        el.puzzleTitleText.textContent = data.title || '不思議な出来事';
        el.puzzleText.textContent = data.puzzle || '';
      }

      updateHeaderAndProgress();
      appendMasterMessage(data.greeting || '準備ができました。質問をどうぞ！');
      renderChips(data.chips || []);
    } catch (err) {
      removeTypingIndicator();
      showToast(err.message);
      appendMasterMessage(`申し訳ありません、問題の準備に失敗しました。\n（${err.message}）`);
      setFinishedUI(true);
    } finally {
      setBusy(false);
    }
  }

  async function submitQuestion(rawQuestion) {
    const question = rawQuestion.trim();
    if (!question || state.busy || state.finished || !state.sessionToken) return;

    el.questionInput.value = '';
    const nextNum = state.questionCount + 1;
    appendUserMessage(question, `質問 ${nextNum}`);
    setBusy(true);
    showTypingIndicator('マスターが判定しています');

    try {
      const data = await callApi({
        action: 'ask',
        sessionToken: state.sessionToken,
        question,
      });

      removeTypingIndicator();
      state.sessionToken = data.sessionToken;
      state.questionCount = data.questionCount;
      if (typeof data.remainingQuestions === 'number') {
        state.remainingQuestions = data.remainingQuestions;
      }

      appendVerdictMessage(data.verdict, data.advice, state.questionCount);

      if (data.status === 'won' || data.status === 'lost') {
        setFinishedUI(true);
        appendResultCard(data.status, data.reveal);
      } else {
        renderChips(data.chips || []);
      }

      updateHeaderAndProgress();
    } catch (err) {
      removeTypingIndicator();
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function requestHint() {
    if (state.busy || state.finished || !state.sessionToken) return;
    setBusy(true);
    showTypingIndicator('ヒントを考えています');

    try {
      const data = await callApi({
        action: 'hint',
        sessionToken: state.sessionToken,
      });
      removeTypingIndicator();
      state.sessionToken = data.sessionToken;
      appendHintMessage(data.hint, data.hintLevel || 1);
    } catch (err) {
      removeTypingIndicator();
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitSolution(rawGuess) {
    const guess = rawGuess.trim();
    if (!guess || state.busy || state.finished || !state.sessionToken) return;

    closeSolveModal();
    appendUserMessage(
      guess,
      state.mode === 'akinator' ? '🎯 ズバリ解答' : '🔎 真相の推理'
    );
    setBusy(true);
    showTypingIndicator('マスターが推理を採点しています');

    try {
      const data = await callApi({
        action: 'solve',
        sessionToken: state.sessionToken,
        guess,
      });

      removeTypingIndicator();
      state.sessionToken = data.sessionToken;
      if (typeof data.questionCount === 'number') {
        state.questionCount = data.questionCount;
      }
      if (typeof data.remainingQuestions === 'number') {
        state.remainingQuestions = data.remainingQuestions;
      }

      if (data.status === 'won' || data.status === 'lost') {
        if (data.feedback) {
          appendMasterMessage(data.feedback);
        }
        setFinishedUI(true);
        appendResultCard(data.status, data.reveal);
      } else {
        appendJudgmentFeedback(data.judgment || 'incorrect', data.feedback || '');
      }

      updateHeaderAndProgress();
    } catch (err) {
      removeTypingIndicator();
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function executeGiveUp() {
    if (state.busy || state.finished || !state.sessionToken) return;
    closeGiveupModal();
    setBusy(true);
    showTypingIndicator('正解を準備しています');

    try {
      const data = await callApi({
        action: 'giveup',
        sessionToken: state.sessionToken,
      });
      removeTypingIndicator();
      state.sessionToken = data.sessionToken;
      setFinishedUI(true);
      appendResultCard('gaveup', data.reveal);
      updateHeaderAndProgress();
    } catch (err) {
      removeTypingIndicator();
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  /* ==================== モーダル制御 ==================== */
  function openSolveModal() {
    if (state.busy || state.finished) return;
    el.solveTextarea.value = '';
    if (state.mode === 'akinator') {
      el.solveModalTitle.textContent = '🎯 ズバリ答える';
      el.solveModalNote.textContent = `秘密の単語を直接解答します（残り回数 ${state.remainingQuestions}回を1回消費します）。`;
      el.solveTextarea.rows = 2;
      el.solveTextarea.placeholder = '例：カレーライス';
    } else {
      el.solveModalTitle.textContent = '🔎 真相を解答する';
      el.solveModalNote.textContent = 'なぜその不思議な出来事が起きたのか、あなたの推理を自由に書いてみてください。外れても質問を続けられます。';
      el.solveTextarea.rows = 4;
      el.solveTextarea.placeholder = '例：実は登場人物は〇〇だったので、△△した…';
    }
    el.solveModal.hidden = false;
    setTimeout(() => el.solveTextarea.focus(), 60);
  }

  function closeSolveModal() {
    el.solveModal.hidden = true;
  }

  function openGiveupModal() {
    if (state.busy || state.finished) return;
    el.giveupModal.hidden = false;
  }

  function closeGiveupModal() {
    el.giveupModal.hidden = true;
  }

  /* ==================== イベント登録 ==================== */
  // モード選択
  function selectMode(mode) {
    state.selectedMode = mode;
    el.modeCards.forEach((card) => {
      const isSelected = card.dataset.mode === mode;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-pressed', String(isSelected));
    });
  }

  el.modeCards.forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.genre-chip')) return;
      selectMode(card.dataset.mode);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectMode(card.dataset.mode);
      }
    });
  });

  // ジャンル選択
  el.genreChips.forEach((chip) => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      selectMode('akinator');
      state.selectedGenre = chip.dataset.genre;
      el.genreChips.forEach((c) => {
        const active = c === chip;
        c.classList.toggle('active', active);
        c.setAttribute('aria-checked', String(active));
      });
    });
  });

  // ゲーム開始
  el.startGameBtn.addEventListener('click', () => {
    startNewGame(state.selectedMode, state.selectedGenre);
  });

  // トップに戻る
  el.backHomeBtn.addEventListener('click', () => {
    if (state.busy) return;
    switchScreen('home');
  });

  el.returnHomeBtn.addEventListener('click', () => {
    if (state.busy) return;
    switchScreen('home');
  });

  // 次の問題へ
  el.nextProblemBtn.addEventListener('click', () => {
    startNewGame(state.mode || state.selectedMode, state.genre || state.selectedGenre);
  });

  // 問題カード開閉
  el.togglePuzzleBtn.addEventListener('click', () => {
    const collapsed = el.puzzleCard.classList.toggle('collapsed');
    el.togglePuzzleBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  // 質問送信
  el.questionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitQuestion(el.questionInput.value);
  });

  // アクションボタン
  el.hintBtn.addEventListener('click', requestHint);
  el.solveBtn.addEventListener('click', openSolveModal);
  el.giveupBtn.addEventListener('click', openGiveupModal);

  // 解答モーダル
  el.closeSolveModal.addEventListener('click', closeSolveModal);
  el.cancelSolveBtn.addEventListener('click', closeSolveModal);
  el.solveModal.addEventListener('click', (e) => {
    if (e.target === el.solveModal) closeSolveModal();
  });
  el.solveForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitSolution(el.solveTextarea.value);
  });

  // ギブアップモーダル
  el.closeGiveupModal.addEventListener('click', closeGiveupModal);
  el.cancelGiveupBtn.addEventListener('click', closeGiveupModal);
  el.giveupModal.addEventListener('click', (e) => {
    if (e.target === el.giveupModal) closeGiveupModal();
  });
  el.confirmGiveupBtn.addEventListener('click', executeGiveUp);
})();
