let authToken = localStorage.getItem("active_token") || "";
let currentUser = null;

const authScreen = document.getElementById("auth-screen");
const memberApp = document.getElementById("member-app");
const navUser = document.getElementById("nav-user");
const memberBadge = document.getElementById("member-badge");

const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");

const navFeedBtn = document.getElementById("nav-feed-btn");
const navMusicBtn = document.getElementById("nav-music-btn");
const feedSection = document.getElementById("feed-section");
const musicSection = document.getElementById("music-section");

function authHeaders() {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

tabLogin.addEventListener("click", () => {
  tabLogin.classList.add("active");
  tabRegister.classList.remove("active");
  loginForm.classList.remove("hidden");
  registerForm.classList.add("hidden");
});

tabRegister.addEventListener("click", () => {
  tabRegister.classList.add("active");
  tabLogin.classList.remove("active");
  registerForm.classList.remove("hidden");
  loginForm.classList.add("hidden");
});

navFeedBtn.addEventListener("click", () => {
  navFeedBtn.classList.add("active");
  navMusicBtn.classList.remove("active");
  feedSection.classList.remove("hidden");
  musicSection.classList.add("hidden");
  loadPosts();
});

navMusicBtn.addEventListener("click", () => {
  navMusicBtn.classList.add("active");
  navFeedBtn.classList.remove("active");
  musicSection.classList.remove("hidden");
  feedSection.classList.add("hidden");
  loadTracks();
});

function setLoggedInState(user, token) {
  currentUser = user;
  if (token) {
    authToken = token;
    localStorage.setItem("active_token", token);
  }

  if (user) {
    authScreen.classList.add("hidden");
    memberApp.classList.remove("hidden");
    navUser.classList.remove("hidden");
    memberBadge.textContent = `${user.display_name} (@${user.username})`;
    loadPosts();
    loadTracks();
  } else {
    authToken = "";
    localStorage.removeItem("active_token");
    authScreen.classList.remove("hidden");
    memberApp.classList.add("hidden");
    navUser.classList.add("hidden");
  }
}

async function initSession() {
  if (!authToken) return setLoggedInState(null);
  const res = await fetch("/api/auth/me", { headers: authHeaders() });
  const data = await res.json();
  setLoggedInState(data.user, null);
}

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("reg-error");
  errEl.textContent = "";

  const res = await fetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: document.getElementById("reg-display-name").value,
      username: document.getElementById("reg-username").value,
      password: document.getElementById("reg-password").value,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error;
    return;
  }
  registerForm.reset();
  setLoggedInState(data.user, data.token);
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("login-error");
  errEl.textContent = "";

  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: document.getElementById("login-username").value,
      password: document.getElementById("login-password").value,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    errEl.textContent = data.error;
    return;
  }
  loginForm.reset();
  setLoggedInState(data.user, data.token);
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST", headers: authHeaders() });
  setLoggedInState(null);
});

const postImageInput = document.getElementById("post-image");
const postImageName = document.getElementById("post-image-name");

postImageInput.addEventListener("change", () => {
  const f = postImageInput.files[0];
  postImageName.textContent = f ? f.name : "Attach photo (optional · JPG, PNG)";
});

async function loadPosts() {
  const res = await fetch("/api/posts");
  const posts = await res.json();
  const list = document.getElementById("posts-list");
  list.innerHTML = "";

  posts.forEach((post) => {
    const card = document.createElement("article");
    card.className = "item-card";
    const time = new Date(post.created_at).toLocaleDateString();

    card.innerHTML = `
      <div class="item-header">
        <span class="author-line">${post.author_name} <span class="handle">@${post.username}</span></span>
        <span class="handle">${time}</span>
      </div>
      <p class="post-caption"></p>
      ${post.image_url ? `<img class="post-img" src="${post.image_url}" alt="Post image" />` : ""}
      <div class="actions">
        <button type="button" class="btn-action btn-like">♥ ${post.likes}</button>
      </div>
    `;

    card.querySelector(".post-caption").textContent = post.caption;
    const likeBtn = card.querySelector(".btn-like");
    likeBtn.addEventListener("click", async () => {
      const r = await fetch(`/api/posts/${post.id}/like`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (r.ok) {
        const d = await r.json();
        likeBtn.textContent = `♥ ${d.likes}`;
      }
    });

    list.appendChild(card);
  });
}

document.getElementById("post-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("post-status");
  status.textContent = "";

  const formData = new FormData();
  formData.append("caption", document.getElementById("post-caption").value);
  if (postImageInput.files[0]) {
    formData.append("image", postImageInput.files[0]);
  }

  const res = await fetch("/api/posts", {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) {
    status.textContent = data.error;
    return;
  }

  e.target.reset();
  postImageName.textContent = "Attach photo (optional · JPG, PNG)";
  loadPosts();
});

const audioInput = document.getElementById("audio-file");
const fileNameDisplay = document.getElementById("file-name-display");
const termsCheckbox = document.getElementById("terms-checkbox");
const submitMusicBtn = document.getElementById("submit-music-btn");

audioInput.addEventListener("change", () => {
  const f = audioInput.files[0];
  fileNameDisplay.textContent = f ? f.name : "Select audio file (MP3, WAV, M4A · max 25MB)";
});

termsCheckbox.addEventListener("change", () => {
  submitMusicBtn.disabled = !termsCheckbox.checked;
});

document.addEventListener(
  "play",
  (event) => {
    document.querySelectorAll("audio").forEach((audio) => {
      if (audio !== event.target) audio.pause();
    });
  },
  true
);

async function loadTracks() {
  const res = await fetch("/api/tracks");
  const tracks = await res.json();
  const list = document.getElementById("tracks-list");
  list.innerHTML = "";

  tracks.forEach((track) => {
    const card = document.createElement("article");
    card.className = "item-card";
    const dateStr = new Date(track.terms_accepted_at).toLocaleDateString();

    card.innerHTML = `
      <div class="item-header">
        <span class="badge">✓ Original Rights &amp; Terms ${track.terms_version} Verified</span>
        <span class="handle">${track.track_type}</span>
      </div>
      <h3 class="track-title"></h3>
      <p class="meta"></p>
      <audio controls preload="metadata"></audio>
      <div class="actions">
        <button type="button" class="btn-action btn-like">♥ ${track.likes}</button>
        <button type="button" class="btn-action btn-report">Report Copyright</button>
      </div>
    `;

    card.querySelector(".track-title").textContent = track.title;
    const handleText = track.username ? ` (@${track.username})` : "";
    card.querySelector(".meta").textContent =
      `By ${track.artist}${handleText} · Terms accepted ${dateStr}`;
    card.querySelector("audio").src = track.audio_url;

    const likeBtn = card.querySelector(".btn-like");
    likeBtn.addEventListener("click", async () => {
      const r = await fetch(`/api/tracks/${track.id}/like`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (r.ok) {
        const d = await r.json();
        likeBtn.textContent = `♥ ${d.likes}`;
      }
    });

    const reportBtn = card.querySelector(".btn-report");
    reportBtn.addEventListener("click", async () => {
      if (!confirm("Report this track if it contains copyrighted music not owned by the uploader?")) return;
      const r = await fetch(`/api/tracks/${track.id}/report`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (r.ok) {
        const d = await r.json();
        if (d.status === "under_review") card.remove();
        else {
          reportBtn.textContent = "Reported";
          reportBtn.disabled = true;
        }
      }
    });

    list.appendChild(card);
  });
}

document.getElementById("upload-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = document.getElementById("music-status");
  status.textContent = "";

  const formData = new FormData();
  formData.append("title", document.getElementById("track-title").value.trim());
  formData.append("trackType", document.getElementById("track-type").value);
  formData.append("termsAccepted", String(termsCheckbox.checked));
  formData.append("audio", audioInput.files[0]);

  submitMusicBtn.disabled = true;
  submitMusicBtn.textContent = "Uploading...";

  try {
    const res = await fetch("/api/tracks", {
      method: "POST",
      headers: authHeaders(),
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed.");

    e.target.reset();
    fileNameDisplay.textContent = "Select audio file (MP3, WAV, M4A · max 25MB)";
    loadTracks();
  } catch (err) {
    status.textContent = err.message;
  } finally {
    submitMusicBtn.textContent = "Agree & Publish Track";
    submitMusicBtn.disabled = !termsCheckbox.checked;
  }
});

initSession();
