/* ═══════════════════════════════════════════════════════
   LURKER AWARDS — Lógica principal (5 canciones, volumen, redes de nominados)
   ═══════════════════════════════════════════════════════ */

let categories = [];
let myVotes = [];
let currentCategory = null;
let selectedNomineeId = null;
let currentUser = null;
let votingOpen = true;
let kickConfigured = true;
let sevenTvEmotes = [];

const TRACKS = [
  { title: 'Canción 1', url: '/music/track-1.mp3' },
  { title: 'Canción 2', url: '/music/track-2.mp3' },
  { title: 'Canción 3', url: '/music/track-3.mp3' },
  { title: 'Canción 4', url: '/music/track-4.mp3' },
  { title: 'Canción 5', url: '/music/track-5.mp3' },
  { title: 'Canción 6', url: '/music/track-6.mp3' },
  { title: 'Canción 7', url: '/music/track-7.mp3' }
];
let currentTrackIndex = 0;

const $ = (sel) => document.querySelector(sel);

const loginPrompt = $('#loginPrompt');
const userLoggedIn = $('#userLoggedIn');
const kickNotConfigured = $('#kickNotConfigured');
const userAvatar = $('#userAvatar');
const userName = $('#userName');
const streamerGrid = $('#streamerCategories');
const chatGrid = $('#chatCategories');
const modal = $('#votingModal');
const modalClose = $('#modalClose');
const modalEmote = $('#modalEmote');
const modalTitle = $('#modalTitle');
const modalDescription = $('#modalDescription');
const nomineesList = $('#nomineesList');
const voteBtn = $('#voteBtn');
const voteStatus = $('#voteStatus');
const toast = $('#toast');
const toastMessage = $('#toastMessage');

const bgMusic = $('#bgMusic');
const musicControl = $('#musicControl');
const prevTrackBtn = $('#prevTrackBtn');
const nextTrackBtn = $('#nextTrackBtn');
const trackSelect = $('#trackSelect');
const volumeSlider = $('#volumeSlider');
const iconPlay = $('#iconPlay');
const iconPause = $('#iconPause');

document.addEventListener('DOMContentLoaded', () => {
  checkAuthStatus();
  loadCategories();
  setupEventListeners();
  setupMusic();
  handleLoginMessages();
});

function handleLoginMessages() {
  const params = new URLSearchParams(window.location.search);

  if (params.get('login') === 'success') {
    showToast('Sesión iniciada con Kick');
    window.history.replaceState({}, '', '/');
  }

  if (params.get('error')) {
    const errors = {
      'kick_not_configured': 'El login con Kick no está configurado en el servidor',
      'auth_denied': 'Acceso denegado. Intentalo de nuevo.',
      'invalid_state': 'Error de seguridad. Intentalo de nuevo.',
      'token_failed': 'Error al conectar con Kick. Intentalo de nuevo.',
      'auth_failed': 'Error de autenticación. Intentalo de nuevo.',
      'user_fetch_failed': 'No se pudo obtener tu info de Kick.',
      'no_token': 'Kick no devolvió un token. Intentalo de nuevo.',
      'missing_verifier': 'Error de sesión. Intentalo de nuevo.'
    };
    showToast(errors[params.get('error')] || 'Error desconocido.', 5000);
    window.history.replaceState({}, '', '/');
  }
}

async function checkAuthStatus() {
  try {
    const statusRes = await fetch('/auth/status');
    const statusData = await statusRes.json();
    kickConfigured = statusData.kickConfigured;

    const res = await fetch('/auth/me');
    const data = await res.json();

    if (data.loggedIn) {
      currentUser = data.user;
      showLoggedIn();
      loadMyVotes();
    } else if (!kickConfigured) {
      showKickNotConfigured();
    } else {
      showLoginPrompt();
    }
  } catch (err) {
    console.error('Error verificando auth:', err);
    showLoginPrompt();
  }
}

function showLoggedIn() {
  loginPrompt.style.display = 'none';
  kickNotConfigured.style.display = 'none';
  userLoggedIn.style.display = 'flex';
  userName.textContent = currentUser.username;
  if (currentUser.avatar) {
    userAvatar.src = currentUser.avatar;
    userAvatar.style.display = 'block';
  }
}

function showLoginPrompt() {
  loginPrompt.style.display = 'flex';
  kickNotConfigured.style.display = 'none';
  userLoggedIn.style.display = 'none';
}

function showKickNotConfigured() {
  loginPrompt.style.display = 'none';
  kickNotConfigured.style.display = 'flex';
  userLoggedIn.style.display = 'none';
}

async function loadCategories() {
  try {
    const res = await fetch('/api/categories');
    const data = await res.json();
    categories = data.categories;
    votingOpen = data.votingOpen;
    sevenTvEmotes = data.sevenTvEmotes || [];
    renderCategories();
    createFallingEmotes();
  } catch (err) {
    console.error('Error cargando categorías:', err);
    showToast('Error cargando las categorías');
  }
}

async function loadMyVotes() {
  try {
    const res = await fetch('/api/my-votes');
    myVotes = await res.json();
    renderCategories();
  } catch (err) {
    console.error('Error cargando votos:', err);
  }
}

function renderCategories() {
  const streamerCats = categories.filter(c => c.type === 'streamer');
  const chatCats = categories.filter(c => c.type === 'chat');

  streamerGrid.innerHTML = streamerCats.map((c, i) => createCategoryCard(c, i)).join('');
  chatGrid.innerHTML = chatCats.map((c, i) => createCategoryCard(c, i + 2)).join('');

  if (!votingOpen) {
    const existing = document.querySelector('.voting-closed-banner');
    if (!existing) {
      const banner = document.createElement('div');
      banner.className = 'voting-closed-banner';
      banner.innerHTML = '<h3>Votaciones Cerradas</h3><p>Las votaciones han terminado. Gracias por participar.</p>';
      const userBar = $('#userBar');
      userBar.parentNode.insertBefore(banner, userBar.nextSibling);
    }
  }
}

function createCategoryCard(category, index) {
  const voted = myVotes.find(v => v.categoryId === category.id);
  const votedBadge = voted ? '<span class="card-voted">VOTADO</span>' : '';
  const emoteSrc = category.emote || '/emotes/emote-1.png';
  const rgbThemes = [
    { text: 'rgb-blue', card: 'card-theme-blue' },
    { text: 'rgb-red', card: 'card-theme-red' },
    { text: 'rgb-tropical', card: 'card-theme-tropical' },
    { text: 'rgb-sunset', card: 'card-theme-sunset' }
  ];
  const theme = rgbThemes[index % rgbThemes.length];

  return `
    <div class="category-card ${theme.card}" style="animation-delay: ${(index % 4) * 0.4}s" onclick="openCategory(${category.id})" role="button" tabindex="0">
      <div class="card-medallion">
        <img class="card-emote" src="${emoteSrc}" alt="${category.name}" loading="lazy">
      </div>
      <div class="card-body">
        <h3 class="card-name ${theme.text}">${category.name}</h3>
        <div class="card-meta">
          <span class="card-nominees-count">${category.nominees.length} nominados</span>
          ${votedBadge}
        </div>
      </div>
    </div>
  `;
}

function renderNomineeSocials(socials) {
  if (!socials) return '';
  const icons = {
    kick: { label: 'K', title: 'Kick' },
    instagram: { label: 'IG', title: 'Instagram' },
    twitter: { label: 'X', title: 'Twitter / X' },
    tiktok: { label: 'TT', title: 'TikTok' },
    youtube: { label: 'YT', title: 'YouTube' },
    twitch: { label: 'TW', title: 'Twitch' },
    soundcloud: { label: 'SC', title: 'SoundCloud' }
  };

  const links = Object.entries(socials)
    .filter(([, url]) => Boolean(url))
    .map(([key, url]) => {
      const info = icons[key] || { label: key.slice(0, 2).toUpperCase(), title: key };
      return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="nominee-social-link" title="${info.title}" onclick="event.stopPropagation()">${info.label}</a>`;
    })
    .join('');

  return links ? `<div class="nominee-socials">${links}</div>` : '';
}

function openCategory(categoryId) {
  currentCategory = categories.find(c => c.id === categoryId);
  if (!currentCategory) return;

  selectedNomineeId = null;
  voteBtn.disabled = true;
  voteStatus.textContent = '';
  voteStatus.className = 'vote-status';

  modalEmote.src = currentCategory.emote || '/emotes/emote-1.png';
  modalEmote.alt = currentCategory.name;
  modalTitle.textContent = currentCategory.name;
  modalDescription.textContent = currentCategory.description;

  const existingVote = myVotes.find(v => v.categoryId === categoryId);

  if (!currentUser) {
    voteStatus.textContent = 'Inicia sesión con Kick para votar';
    voteStatus.className = 'vote-status error';
    voteBtn.style.display = 'none';
  } else if (existingVote) {
    voteStatus.textContent = 'Ya votaste en esta categoría';
    voteStatus.className = 'vote-status already-voted';
    voteBtn.style.display = 'none';
  } else {
    voteBtn.style.display = '';
  }

  nomineesList.innerHTML = currentCategory.nominees.map(n => {
    const isSelected = existingVote && existingVote.nomineeId === n.id;
    const socialsHtml = renderNomineeSocials(n.socials);
    const videoHtml = n.videoUrl
      ? `<div class="nominee-video-wrap">
           <video class="nominee-video" src="${n.videoUrl}" controls preload="metadata" onclick="event.stopPropagation()" style="width:100%;max-height:220px;border-radius:10px;margin-top:8px;background:#000;"></video>
         </div>`
      : '';
    return `
      <div class="nominee-option ${isSelected ? 'selected' : ''}" onclick="selectNominee(${n.id}, this)" role="button" tabindex="0">
        <div class="nominee-left">
          <div class="nominee-radio"></div>
          <span class="nominee-name">${n.name}</span>
        </div>
        ${socialsHtml}
        ${videoHtml}
      </div>
    `;
  }).join('');

  if (existingVote || !currentUser) {
    nomineesList.querySelectorAll('.nominee-option').forEach(el => {
      el.style.opacity = el.classList.contains('selected') ? '1' : '0.65';
      el.onclick = null;
    });
  }

  modal.classList.add('active');
  document.body.style.overflow = 'hidden';
}

function selectNominee(nomineeId, element) {
  if (!currentUser) {
    showToast('Primero inicia sesión con tu cuenta de Kick');
    closeModal();
    return;
  }

  selectedNomineeId = nomineeId;
  voteBtn.disabled = false;

  nomineesList.querySelectorAll('.nominee-option').forEach(el => el.classList.remove('selected'));
  element.classList.add('selected');
}

async function submitVote() {
  if (!currentUser || !selectedNomineeId || !currentCategory) return;

  voteBtn.disabled = true;
  voteStatus.textContent = 'Enviando voto...';
  voteStatus.className = 'vote-status';

  try {
    const res = await fetch('/api/vote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoryId: currentCategory.id,
        nomineeId: selectedNomineeId
      })
    });

    const data = await res.json();

    if (res.ok) {
      voteStatus.textContent = data.message;
      voteStatus.className = 'vote-status success';
      showToast(data.message);
      launchConfetti();

      myVotes.push({ categoryId: currentCategory.id, nomineeId: selectedNomineeId });
      voteBtn.style.display = 'none';

      nomineesList.querySelectorAll('.nominee-option').forEach(el => {
        el.onclick = null;
        if (!el.classList.contains('selected')) {
          el.style.opacity = '0.65';
        }
      });

      renderCategories();
    } else {
      voteStatus.textContent = data.error;
      voteStatus.className = 'vote-status error';
      voteBtn.disabled = false;
      if (res.status === 409) {
        voteStatus.className = 'vote-status already-voted';
        showToast(data.error);
      } else if (res.status === 401) {
        showToast('Debes iniciar sesión con Kick');
      }
    }
  } catch (err) {
    voteStatus.textContent = 'Error de conexión. Intenta de nuevo.';
    voteStatus.className = 'vote-status error';
    voteBtn.disabled = false;
  }
}

function closeModal() {
  modal.classList.remove('active');
  document.body.style.overflow = '';
  currentCategory = null;
  selectedNomineeId = null;
}

function setupEventListeners() {
  modalClose.addEventListener('click', closeModal);
  voteBtn.addEventListener('click', submitVote);

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

// ═══════════════════════════════════════════════════════
// PLAYLIST DE MÚSICA (5 canciones + volumen)
// ═══════════════════════════════════════════════════════

function setupMusic() {
  bgMusic.volume = volumeSlider.value / 100;
  bgMusic.src = TRACKS[currentTrackIndex].url;
  let userPaused = false;

  const updateIcons = (playing) => {
    iconPlay.style.display = playing ? 'none' : 'block';
    iconPause.style.display = playing ? 'block' : 'none';
  };

  const playTrack = async (index) => {
    currentTrackIndex = (index + TRACKS.length) % TRACKS.length;
    trackSelect.value = String(currentTrackIndex);
    bgMusic.src = TRACKS[currentTrackIndex].url;
    userPaused = false;
    try {
      await bgMusic.play();
      updateIcons(true);
    } catch {
      updateIcons(false);
    }
  };

  musicControl.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (bgMusic.paused) {
      userPaused = false;
      try {
        await bgMusic.play();
        updateIcons(true);
      } catch {
        showToast('No se pudo reproducir la canción');
      }
    } else {
      userPaused = true;
      bgMusic.pause();
      updateIcons(false);
    }
  });

  prevTrackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    playTrack(currentTrackIndex - 1);
  });

  nextTrackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    playTrack(currentTrackIndex + 1);
  });

  trackSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    playTrack(parseInt(e.target.value, 10));
  });

  volumeSlider.addEventListener('input', (e) => {
    e.stopPropagation();
    bgMusic.volume = e.target.value / 100;
  });

  bgMusic.addEventListener('ended', () => {
    playTrack(currentTrackIndex + 1);
  });

  const startOnFirstInteraction = async () => {
    if (!userPaused && bgMusic.paused) {
      try {
        await bgMusic.play();
        updateIcons(true);
      } catch {
        // El usuario puede darle play manualmente
      }
    }
  };
  document.addEventListener('click', startOnFirstInteraction, { once: true });
}

// ═══════════════════════════════════════════════════════
// LLUVIA DE EMOTE DE FONDO
// ═══════════════════════════════════════════════════════

function createFallingEmotes() {
  const container = $('#floatingEmotes');
  container.innerHTML = '';

  const defaultBgEmotes = [
    { name: 'Emote 1', url: '/emotes/emote-1.png' },
    { name: 'Bg 1', url: '/emotes/bg-1.png' },
    { name: 'Bg 2', url: '/emotes/bg-2.png' },
    { name: 'Bg 3', url: '/emotes/bg-3.png' },
    { name: 'Bg 4', url: '/emotes/bg-4.png' },
    { name: 'Bg 5', url: '/emotes/bg-5.png' },
    { name: 'Bg 6', url: '/emotes/bg-6.png' }
  ];

  const emotes = sevenTvEmotes.length > 1
    ? sevenTvEmotes
    : defaultBgEmotes;

  const count = 28;

  for (let i = 0; i < count; i++) {
    const item = document.createElement('div');
    item.className = 'falling-emote';

    const emote = emotes[i % emotes.length];
    const img = document.createElement('img');
    img.src = emote.url;
    img.alt = emote.name || 'Emote';
    img.loading = 'lazy';
    const size = 36 + Math.random() * 26;
    img.style.width = size + 'px';
    img.style.height = size + 'px';
    item.appendChild(img);

    item.style.left = Math.random() * 96 + '%';
    item.style.animationDuration = (11 + Math.random() * 14) + 's';
    item.style.animationDelay = (-Math.random() * 20) + 's';
    container.appendChild(item);
  }
}

// ═══════════════════════════════════════════════════════
// CONFETI VERANIEGO
// ═══════════════════════════════════════════════════════

function launchConfetti() {
  const canvas = $('#confettiCanvas');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#ff5e62', '#00c2cb', '#ffb703', '#10b981', '#ff8c42', '#0096ff'];
  const particles = [];

  for (let i = 0; i < 140; i++) {
    particles.push({
      x: canvas.width / 2 + (Math.random() - 0.5) * 200,
      y: canvas.height / 2,
      vx: (Math.random() - 0.5) * 20,
      vy: (Math.random() - 1) * 20 - 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: Math.random() * 8 + 4,
      rotation: Math.random() * 360,
      rotationSpeed: (Math.random() - 0.5) * 10,
      gravity: 0.3,
      opacity: 1,
      shape: Math.random() > 0.5 ? 'rect' : 'circle'
    });
  }

  let frame = 0;
  const maxFrames = 170;

  function animate() {
    if (frame > maxFrames) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    particles.forEach(p => {
      p.x += p.vx;
      p.vy += p.gravity;
      p.y += p.vy;
      p.rotation += p.rotationSpeed;
      p.vx *= 0.99;
      p.opacity = Math.max(0, 1 - frame / maxFrames);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation * Math.PI / 180);
      ctx.globalAlpha = p.opacity;
      ctx.fillStyle = p.color;

      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    });

    frame++;
    requestAnimationFrame(animate);
  }

  animate();
}

function showToast(message, duration = 3000) {
  toastMessage.textContent = message;
  toast.classList.add('show');

  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => {
    toast.classList.remove('show');
  }, duration);
}
