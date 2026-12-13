/* =====================================================
   МОС – СЛИВЕН
   Основна система – Google вход, права и администрация
===================================================== */

const MOS_CONFIG = {
  supabaseUrl: "https://yxjacpegrooryrsnbptv.supabase.co",
  supabaseKey: "sb_publishable_SavU3vEukEZYZ4peMZmO0Q_rbQ9NSLZ",
  siteUrl: "https://mos-sliven.slavov650712.workers.dev",
  adminEmail: "slavov650712@gmail.com"
};

const supabaseClient = window.supabase.createClient(
  MOS_CONFIG.supabaseUrl,
  MOS_CONFIG.supabaseKey
);

window.MOS_DB = supabaseClient;

const MOS_MEDIA_BUCKET = "mos-media";

const PERMISSION_KEYS = [
  "admin_panel_access",
  "staff_mail_access",
  "can_manage_news",
  "can_manage_events",
  "can_manage_initiatives",
  "can_manage_gallery",
  "can_manage_team",
  "can_manage_documents",
  "can_view_registrations",
  "can_manage_members",
  "can_view_notifications",
  "can_view_audit_log"
];

const defaultPermissions = Object.fromEntries(
  PERMISSION_KEYS.map(key => [key, false])
);

window.MOS_ACCESS = {
  adminPanel: false,
  staffMail: false,
  permissions: { ...defaultPermissions },
  mailboxes: []
};

window.MOS_STATE = {
  user: null,
  profile: null,
  loading: true,
  members: []
};

const $ = id => document.getElementById(id);

function showMessage(element, message, success = false) {
  if (!element) return;
  element.textContent = message;
  element.style.color = success ? "#16803c" : "#c62828";
}

function isSuperAdmin() {
  return window.MOS_STATE.profile?.role === "super_admin";
}

function hasPermission(name) {
  return isSuperAdmin() ||
    window.MOS_ACCESS.permissions?.[name] === true;
}

window.MOS_HAS_PERMISSION = hasPermission;

function resetAccess() {
  window.MOS_ACCESS = {
    adminPanel: false,
    staffMail: false,
    permissions: { ...defaultPermissions },
    mailboxes: []
  };

  window.MOS_STATE = {
    user: null,
    profile: null,
    loading: false,
    members: []
  };
}

function showLoggedOutMenu() {
  if ($("login-nav-link")) $("login-nav-link").hidden = false;
  if ($("user-menu")) $("user-menu").hidden = true;
  if ($("admin-panel-nav-link")) $("admin-panel-nav-link").hidden = true;
  if ($("staff-mail-nav-link")) $("staff-mail-nav-link").hidden = true;

  resetAccess();
}

function showLoggedInMenu(user, profile, permissions, mailboxes) {
  if ($("login-nav-link")) $("login-nav-link").hidden = true;
  if ($("user-menu")) $("user-menu").hidden = false;

  if ($("logged-user-name")) {
    $("logged-user-name").textContent =
      profile.full_name ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email ||
      "Потребител";
  }

  window.MOS_ACCESS = {
    adminPanel: permissions.admin_panel_access === true,
    staffMail: permissions.staff_mail_access === true,
    permissions,
    mailboxes
  };

  window.MOS_STATE.user = user;
  window.MOS_STATE.profile = profile;
  window.MOS_STATE.loading = false;

  if ($("admin-panel-nav-link")) {
    $("admin-panel-nav-link").hidden =
      permissions.admin_panel_access !== true;
  }

  if ($("staff-mail-nav-link")) {
    $("staff-mail-nav-link").hidden =
      permissions.staff_mail_access !== true;
  }

  updateAdminNavigation();
}

async function getApprovedProfile(user) {
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw new Error("Грешка при проверка на профила.");
  if (!data) throw new Error("Не е намерен профилът ти.");

  if (data.status !== "approved") {
    throw new Error("Профилът ти все още чака одобрение.");
  }

  return data;
}

async function getUserPermissions(profile) {
  if (profile.role === "super_admin") {
    return Object.fromEntries(
      PERMISSION_KEYS.map(key => [key, true])
    );
  }

  const { data, error } = await supabaseClient
    .from("mos_user_permissions")
    .select(PERMISSION_KEYS.join(","))
    .eq("user_id", profile.id)
    .maybeSingle();

  if (error) {
    console.error(error);
    return { ...defaultPermissions };
  }

  return {
    ...defaultPermissions,
    ...(data || {})
  };
}

async function getMailboxPermissions(profile) {
  if (profile.role === "super_admin") return [];

  const { data, error } = await supabaseClient
    .from("mos_mailbox_permissions")
    .select("mailbox_id, can_read, can_send, can_manage")
    .eq("user_id", profile.id);

  if (error) {
    console.error(error);
    return [];
  }

  return (data || []).map(item => ({
    mailboxId: item.mailbox_id,
    canRead: item.can_read,
    canSend: item.can_send,
    canManage: item.can_manage
  }));
}

/* =====================================================
   АВТЕНТИКАЦИЯ
===================================================== */

async function handleAuthenticatedUser(user) {
  if (!user) {
    showLoggedOutMenu();
    return;
  }

  window.MOS_STATE.loading = true;

  try {
    const profile = await getApprovedProfile(user);
    const permissions = await getUserPermissions(profile);
    const mailboxes = await getMailboxPermissions(profile);

    showLoggedInMenu(user, profile, permissions, mailboxes);

    showMessage($("login-message"), "Успешно влизане!", true);

    if (permissions.admin_panel_access) {
      await loadDashboard();
    }

    await Promise.all([
      loadNews(),
      loadEvents(),
      loadPublicGallery(),
      loadPublicInitiatives(),
      loadPublicTeam()
    ]);

  } catch (error) {
    showLoggedOutMenu();
    showMessage($("login-message"), error.message);
    await supabaseClient.auth.signOut();
  }
}

if ($("google-login")) {
  $("google-login").addEventListener("click", async () => {
    showMessage(
      $("login-message"),
      "Пренасочваме към Google...",
      true
    );

    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: MOS_CONFIG.siteUrl
      }
    });

    if (error) {
      showMessage($("login-message"), error.message);
    }
  });
}

if ($("logout-button")) {
  $("logout-button").addEventListener("click", async () => {
    const { error } = await supabaseClient.auth.signOut();

    if (error) {
      alert("Неуспешно излизане: " + error.message);
      return;
    }

    showLoggedOutMenu();
    document.querySelector('[data-page="начало"]')?.click();
  });
}

supabaseClient.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    showLoggedOutMenu();
  } else if (
    (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") &&
    session?.user
  ) {
    setTimeout(() => {
      handleAuthenticatedUser(session.user);
    }, 0);
  }
});

/* =====================================================
   АДМИНИСТРАТИВНА НАВИГАЦИЯ
===================================================== */

const ADMIN_PERMISSION_MAP = {
  members: "can_manage_members",
  news: "can_manage_news",
  events: "can_manage_events",
  initiatives: "can_manage_initiatives",
  gallery: "can_manage_gallery",
  team: "can_manage_team",
  documents: "can_manage_documents",
  registrations: "can_view_registrations",
  notifications: "can_view_notifications",
  audit: "can_view_audit_log"
};

function updateAdminNavigation() {
  document.querySelectorAll("[data-admin-section]").forEach(section => {
    const permission = ADMIN_PERMISSION_MAP[section.dataset.adminSection];

    if (permission) {
      section.hidden = !hasPermission(permission);
    }
  });

  document.querySelectorAll("[data-admin-tab]").forEach(tab => {
    const permission = ADMIN_PERMISSION_MAP[tab.dataset.adminTab];

    if (permission) {
      tab.hidden = !hasPermission(permission);
    }
  });

  document.querySelectorAll("[data-admin-section]").forEach(section => {
    if (section.hidden) return;

    const name = section.dataset.adminSection;

    if (name === "settings" && !isSuperAdmin()) {
      section.hidden = true;
    }
  });

  document.querySelectorAll("[data-admin-tab]").forEach(tab => {
    if (tab.dataset.adminTab === "settings") {
      tab.hidden = !isSuperAdmin();
    }
  });
}

/* =====================================================
   STORAGE – СНИМКИ И ВИДЕО
===================================================== */

function normalizeMediaList(value) {
  if (!Array.isArray(value)) return [];

  return value.map(item => {
    if (typeof item === "string") {
      return {
        url: item,
        path: null,
        name: "Медия",
        type: ""
      };
    }

    if (item && typeof item.url === "string") {
      return item;
    }

    return null;
  }).filter(Boolean);
}

async function uploadMediaFiles(folder, inputElement, imagesOnly = false) {
  const files = Array.from(inputElement?.files || []);

  if (!files.length) return [];

  if (!window.MOS_STATE.user?.id) {
    throw new Error("Трябва да си влязъл в профила си.");
  }

  const uploaded = [];

  try {
    for (const file of files) {
      const isImage = file.type.startsWith("image/");
      const isVideo = file.type.startsWith("video/");

      if (imagesOnly && !isImage) {
        throw new Error(`Файлът „${file.name}“ трябва да бъде снимка.`);
      }

      if (!imagesOnly && !isImage && !isVideo) {
        throw new Error(`Файлът „${file.name}“ не е снимка или видео.`);
      }

      const safeName = file.name
        .normalize("NFKD")
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/_+/g, "_");

      const path =
        `${folder}/${window.MOS_STATE.user.id}/` +
        `${Date.now()}_${crypto.randomUUID()}_${safeName}`;

      const { error } = await supabaseClient.storage
        .from(MOS_MEDIA_BUCKET)
        .upload(path, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || undefined
        });

      if (error) throw error;

      const { data } = supabaseClient.storage
        .from(MOS_MEDIA_BUCKET)
        .getPublicUrl(path);

      uploaded.push({
        url: data.publicUrl,
        path,
        name: file.name,
        type: file.type
      });
    }

    return uploaded;

  } catch (error) {
    const paths = uploaded.map(item => item.path).filter(Boolean);

    if (paths.length) {
      await supabaseClient.storage
        .from(MOS_MEDIA_BUCKET)
        .remove(paths);
    }

    throw error;
  }
}

async function removeMediaFiles(items) {
  const paths = normalizeMediaList(items)
    .map(item => item.path)
    .filter(Boolean);

  if (!paths.length) return;

  const { error } = await supabaseClient.storage
    .from(MOS_MEDIA_BUCKET)
    .remove(paths);

  if (error) console.error("Грешка при изтриване на медия:", error);
}

function renderMediaItems(items, title = "Медия") {
  const fragment = document.createDocumentFragment();

  normalizeMediaList(items).forEach((media, index) => {
    if (!media.url) return;

    const isVideo =
      (media.type || "").startsWith("video/") ||
      /\.(mp4|webm|ogg|mov)(\?|$)/i.test(media.url);

    let element;

    if (isVideo) {
      element = document.createElement("video");
      element.controls = true;
      element.preload = "metadata";
      element.playsInline = true;
    } else {
      element = document.createElement("img");
      element.loading = "lazy";
      element.alt = `${title} – ${index + 1}`;
    }

    element.src = media.url;
    element.classList.add("mos-media-item");
    element.style.maxWidth = "100%";
    element.style.width = "100%";
    element.style.height = "auto";
    element.style.display = "block";
    element.style.borderRadius = "12px";

    fragment.append(element);
  });

  return fragment;
}

function setupMediaPreview(inputId, previewId, imagesOnly = false) {
  const input = $(inputId);
  const preview = $(previewId);

  if (!input || !preview || input.dataset.previewReady === "true") {
    return;
  }

  input.dataset.previewReady = "true";

  input.addEventListener("change", () => {
    preview.replaceChildren();

    Array.from(input.files || []).forEach(file => {
      if (imagesOnly && !file.type.startsWith("image/")) return;

      const url = URL.createObjectURL(file);

      const item = document.createElement(
        file.type.startsWith("video/") ? "video" : "img"
      );

      item.src = url;
      item.className = "mos-media-item";
      item.style.maxWidth = "100%";
      item.style.width = "100%";
      item.style.height = "auto";
      item.style.display = "block";
      item.style.borderRadius = "12px";

      if (item.tagName === "VIDEO") {
        item.controls = true;
        item.muted = true;
      } else {
        item.alt = file.name;
      }

      item.addEventListener("load", () => URL.revokeObjectURL(url), {
        once: true
      });

      item.addEventListener("loadeddata", () => URL.revokeObjectURL(url), {
        once: true
      });

      preview.append(item);
    });
  });
}

[
  ["news-media", "news-media-preview"],
  ["event-media", "event-media-preview"],
  ["gallery-media", "gallery-media-preview"]
].forEach(([input, preview]) => {
  setupMediaPreview(input, preview);
});

setupMediaPreview("initiative-media", "initiative-media-preview");
setupMediaPreview("team-avatar-file", "team-avatar-preview", true);
setupMediaPreview("setting-logo-file", "setting-logo-preview", true);
setupMediaPreview("setting-favicon-file", "setting-favicon-preview", true);

/* =====================================================
   ПОМОЩНИК ЗА АДМИНИСТРАТИВНИ СПИСЪЦИ
===================================================== */

function createAdminButton(label, callback) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", callback);
  return button;
}

function createAdminRow(titleText, statusText = "") {
  const row = document.createElement("div");
  row.className = "admin-list-item";

  const title = document.createElement("strong");
  title.textContent = titleText;

  row.append(title);

  if (statusText) {
    const status = document.createElement("span");
    status.textContent = statusText;
    row.append(status);
  }

  return row;
}

function parseStoredMedia(form) {
  try {
    return normalizeMediaList(
      JSON.parse(form.dataset.mediaUrls || "[]")
    );
  } catch {
    return [];
  }
}

function resetEditForm(form, previewId) {
  if (!form) return;

  form.reset();
  delete form.dataset.editId;
  delete form.dataset.mediaUrls;

  if (previewId && $(previewId)) {
    $(previewId).replaceChildren();
  }
}

/* =====================================================
   НОВИНИ
===================================================== */

async function loadNews() {
  const container = $("news-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("id, title, summary, content, image_url, media_urls, created_at")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Новини:", error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани новини.";
    return;
  }

  data.forEach(post => {
    const article = document.createElement("article");
    const title = document.createElement("h3");
    const summary = document.createElement("p");

    title.textContent = post.title;
    summary.textContent = post.summary || post.content || "";

    article.append(title, summary);

    const media = normalizeMediaList(post.media_urls);

    if (media.length) {
      const mediaBox = document.createElement("div");
      mediaBox.className = "public-media-grid";
      mediaBox.append(renderMediaItems(media, post.title));
      article.append(mediaBox);
    } else if (post.image_url) {
      const image = document.createElement("img");
      image.src = post.image_url;
      image.alt = post.title;
      image.loading = "lazy";
      article.prepend(image);
    }

    container.append(article);
  });
}

async function loadAdminNews() {
  if (!hasPermission("can_manage_news")) return;

  const container = $("admin-news-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  (data || []).forEach(post => {
    const row = createAdminRow(
      post.title,
      post.published ? "Публикувана" : "Чернова"
    );

    row.append(createAdminButton("Редактирай", () => {
      $("news-title").value = post.title || "";
      $("news-summary").value = post.summary || "";
      $("news-content").value = post.content || "";
      $("news-image").value = post.image_url || "";
      $("news-published").checked = post.published === true;

      $("admin-news-form").dataset.editId = post.id;
      $("admin-news-form").dataset.mediaUrls =
        JSON.stringify(normalizeMediaList(post.media_urls));

      $("news-media-preview")?.replaceChildren(
        renderMediaItems(post.media_urls, post.title)
      );

      $("admin-news-form").scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }));

    row.append(createAdminButton("Изтрий", async () => {
      if (!confirm("Сигурен ли си, че искаш да изтриеш тази новина?")) {
        return;
      }

      const { error: deleteError } = await supabaseClient
        .from("mos_posts")
        .delete()
        .eq("id", post.id);

      if (deleteError) {
        showMessage($("news-admin-status"), deleteError.message);
        return;
      }

      await removeMediaFiles(post.media_urls);
      await loadAdminNews();
      await loadNews();

      showMessage($("news-admin-status"), "Новината е изтрита.", true);
    }));

    container.append(row);
  });
}

if ($("admin-news-form")) {
  $("admin-news-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_news")) {
      showMessage($("news-admin-status"), "Нямаш право да управляваш новини.");
      return;
    }

    const form = event.currentTarget;

    const record = {
      title: $("news-title").value.trim(),
      summary: $("news-summary").value.trim(),
      content: $("news-content").value.trim(),
      image_url: $("news-image").value.trim() || null,
      published: $("news-published").checked
    };

    if (!record.title || !record.content) {
      showMessage($("news-admin-status"), "Попълни заглавие и съдържание.");
      return;
    }

    try {
      const previousMedia = parseStoredMedia(form);
      const newMedia = await uploadMediaFiles("news", $("news-media"));

      record.media_urls = [...previousMedia, ...newMedia];

      if (!record.image_url) {
        record.image_url =
          record.media_urls.find(item =>
            (item.type || "").startsWith("image/")
          )?.url || null;
      }

    } catch (error) {
      showMessage(
        $("news-admin-status"),
        "Качването неуспешно: " + error.message
      );
      return;
    }

    const editId = form.dataset.editId;

    const query = editId
      ? supabaseClient.from("mos_posts").update(record).eq("id", editId)
      : supabaseClient.from("mos_posts").insert({
          ...record,
          author_id: window.MOS_STATE.user.id
        });

    const { error } = await query;

    if (error) {
      showMessage($("news-admin-status"), error.message);
      return;
    }

    resetEditForm(form, "news-media-preview");

    showMessage($("news-admin-status"), "Новината е запазена успешно.", true);

    await loadAdminNews();
    await loadNews();
  });
}

/* =====================================================
   СЪБИТИЯ
===================================================== */

async function loadEvents() {
  const container = $("events-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("id, title, description, location, event_date, end_date, media_urls")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Събития:", error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани събития.";
    return;
  }

  data.forEach(item => {
    const article = document.createElement("article");
    const title = document.createElement("h3");
    const description = document.createElement("p");
    const details = document.createElement("p");

    title.textContent = item.title;
    description.textContent = item.description || "";

    details.textContent = [
      item.event_date
        ? new Date(item.event_date).toLocaleString("bg-BG")
        : "",
      item.location || ""
    ].filter(Boolean).join(" • ");

    article.append(title, description, details);

    const media = normalizeMediaList(item.media_urls);

    if (media.length) {
      const mediaBox = document.createElement("div");
      mediaBox.className = "public-media-grid";
      mediaBox.append(renderMediaItems(media, item.title));
      article.append(mediaBox);
    }

    container.append(article);
  });
}

async function loadAdminEvents() {
  if (!hasPermission("can_manage_events")) return;

  const container = $("admin-events-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("*")
    .order("event_date", { ascending: true });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  (data || []).forEach(item => {
    const row = createAdminRow(
      item.title,
      item.published ? "Публикувано" : "Чернова"
    );

    row.append(createAdminButton("Редактирай", () => {
      $("event-title").value = item.title || "";
      $("event-description").value = item.description || "";
      $("event-location").value = item.location || "";

      $("event-date").value = item.event_date
        ? item.event_date.slice(0, 16)
        : "";

      $("event-end-date").value = item.end_date
        ? item.end_date.slice(0, 16)
        : "";

      $("event-published").checked = item.published === true;

      $("admin-event-form").dataset.editId = item.id;
      $("admin-event-form").dataset.mediaUrls =
        JSON.stringify(normalizeMediaList(item.media_urls));

      $("event-media-preview")?.replaceChildren(
        renderMediaItems(item.media_urls, item.title)
      );
    }));

    row.append(createAdminButton("Изтрий", async () => {
      if (!confirm("Да изтрия ли събитието?")) return;

      const { error: deleteError } = await supabaseClient
        .from("mos_events")
        .delete()
        .eq("id", item.id);

      if (deleteError) {
        showMessage($("events-admin-status"), deleteError.message);
        return;
      }

      await removeMediaFiles(item.media_urls);
      await loadAdminEvents();
      await loadEvents();

      showMessage($("events-admin-status"), "Събитието е изтрито.", true);
    }));

    container.append(row);
  });
}

if ($("admin-event-form")) {
  $("admin-event-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_events")) {
      showMessage($("events-admin-status"), "Нямаш право да управляваш събития.");
      return;
    }

    const form = event.currentTarget;

    const record = {
      title: $("event-title").value.trim(),
      description: $("event-description").value.trim(),
      location: $("event-location").value.trim(),
      event_date: $("event-date").value || null,
      end_date: $("event-end-date").value || null,
      published: $("event-published").checked
    };

    if (!record.title || !record.event_date) {
      showMessage($("events-admin-status"), "Попълни заглавие и дата.");
      return;
    }

    try {
      const previousMedia = parseStoredMedia(form);
      const newMedia = await uploadMediaFiles("events", $("event-media"));

      record.media_urls = [...previousMedia, ...newMedia];

    } catch (error) {
      showMessage(
        $("events-admin-status"),
        "Качването неуспешно: " + error.message
      );
      return;
    }

    const editId = form.dataset.editId;

    const query = editId
      ? supabaseClient.from("mos_events").update(record).eq("id", editId)
      : supabaseClient.from("mos_events").insert(record);

    const { error } = await query;

    if (error) {
      showMessage($("events-admin-status"), error.message);
      return;
    }

    resetEditForm(form, "event-media-preview");

    showMessage($("events-admin-status"), "Събитието е запазено.", true);

    await loadAdminEvents();
    await loadEvents();
  });
}

/* =====================================================
   ИНИЦИАТИВИ – АДМИНИСТРАЦИЯ И ПУБЛИЧНА ЧАСТ
===================================================== */

function createInitiativesAdminForm() {
  const section = document.querySelector(
    '[data-admin-section="initiatives"]'
  );

  if (!section || $("admin-initiatives-form")) return;

  const oldContent = section.querySelector(".admin-note");
  if (oldContent) oldContent.remove();

  const oldPlaceholder = section.querySelector(".readonly-label");
  if (oldPlaceholder) oldPlaceholder.remove();

  const form = document.createElement("form");
  form.id = "admin-initiatives-form";

  form.innerHTML = `
    <h3>Добави или редактирай инициатива</h3>

    <label for="initiative-title">Заглавие</label>
    <input id="initiative-title" type="text" required>

    <label for="initiative-description">Кратко описание</label>
    <textarea id="initiative-description"></textarea>

    <label for="initiative-content">Пълно описание</label>
    <textarea id="initiative-content"></textarea>

    <label for="initiative-media">Снимки и видеа</label>
    <input id="initiative-media" type="file" accept="image/*,video/*" multiple>

    <div id="initiative-media-preview"></div>

    <label>
      <input id="initiative-published" type="checkbox">
      Публикувана
    </label>

    <button type="submit">Запази инициативата</button>
    <button type="button" id="initiative-cancel-edit">Откажи редакцията</button>

    <p id="initiatives-admin-status"></p>
    <div id="admin-initiatives-list"></div>
  `;

  section.append(form);

  setupMediaPreview("initiative-media", "initiative-media-preview");

  $("initiative-cancel-edit").addEventListener("click", () => {
    resetEditForm(form, "initiative-media-preview");
    showMessage($("initiatives-admin-status"), "Редакцията е отказана.", true);
  });

  form.addEventListener("submit", saveInitiative);
}

async function loadPublicInitiatives() {
  const container = $("initiatives-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_initiatives")
    .select("id, title, description, content, image_url, media_urls, created_at")
    .eq("published", true)
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Инициативи:", error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани инициативи.";
    return;
  }

  data.forEach(item => {
    const article = document.createElement("article");
    const title = document.createElement("h3");
    const description = document.createElement("p");

    title.textContent = item.title;
    description.textContent = item.description || item.content || "";

    article.append(title, description);

    const media = normalizeMediaList(item.media_urls);

    if (media.length) {
      const mediaBox = document.createElement("div");
      mediaBox.className = "public-media-grid";
      mediaBox.append(renderMediaItems(media, item.title));
      article.append(mediaBox);
    } else if (item.image_url) {
      const image = document.createElement("img");
      image.src = item.image_url;
      image.alt = item.title;
      image.loading = "lazy";
      article.append(image);
    }

    container.append(article);
  });
}

async function loadAdminInitiatives() {
  if (!hasPermission("can_manage_initiatives")) return;

  createInitiativesAdminForm();

  const container = $("admin-initiatives-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_initiatives")
    .select("*")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма инициативи.";
    return;
  }

  data.forEach(item => {
    const row = createAdminRow(
      item.title,
      item.published ? "Публикувана" : "Чернова"
    );

    row.append(createAdminButton("Редактирай", () => {
      $("initiative-title").value = item.title || "";
      $("initiative-description").value = item.description || "";
      $("initiative-content").value = item.content || "";
      $("initiative-published").checked = item.published === true;

      $("admin-initiatives-form").dataset.editId = item.id;
      $("admin-initiatives-form").dataset.mediaUrls =
        JSON.stringify(normalizeMediaList(item.media_urls));

      $("initiative-media-preview")?.replaceChildren(
        renderMediaItems(item.media_urls, item.title)
      );

      $("admin-initiatives-form").scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }));

    row.append(createAdminButton("Изтрий", async () => {
      if (!confirm("Да изтрия ли тази инициатива?")) return;

      const { error: deleteError } = await supabaseClient
        .from("mos_initiatives")
        .delete()
        .eq("id", item.id);

      if (deleteError) {
        showMessage($("initiatives-admin-status"), deleteError.message);
        return;
      }

      await removeMediaFiles(item.media_urls);
      await loadAdminInitiatives();
      await loadPublicInitiatives();

      showMessage(
        $("initiatives-admin-status"),
        "Инициативата е изтрита.",
        true
      );
    }));

    container.append(row);
  });
}

async function saveInitiative(event) {
  event.preventDefault();

  if (!hasPermission("can_manage_initiatives")) {
    showMessage(
      $("initiatives-admin-status"),
      "Нямаш право да управляваш инициативи."
    );
    return;
  }

  const form = event.currentTarget;

  const record = {
    title: $("initiative-title").value.trim(),
    description: $("initiative-description").value.trim(),
    content: $("initiative-content").value.trim(),
    published: $("initiative-published").checked
  };

  if (!record.title) {
    showMessage($("initiatives-admin-status"), "Въведи заглавие.");
    return;
  }

  try {
    const previousMedia = parseStoredMedia(form);
    const newMedia = await uploadMediaFiles(
      "initiatives",
      $("initiative-media")
    );

    record.media_urls = [...previousMedia, ...newMedia];

    record.image_url =
      record.media_urls.find(item =>
        (item.type || "").startsWith("image/")
      )?.url || null;

  } catch (error) {
    showMessage(
      $("initiatives-admin-status"),
      "Качването неуспешно: " + error.message
    );
    return;
  }

  const editId = form.dataset.editId;

  const query = editId
    ? supabaseClient.from("mos_initiatives").update(record).eq("id", editId)
    : supabaseClient.from("mos_initiatives").insert({
        ...record,
        created_by: window.MOS_STATE.user.id
      });

  const { error } = await query;

  if (error) {
    showMessage($("initiatives-admin-status"), error.message);
    return;
  }

  resetEditForm(form, "initiative-media-preview");

  showMessage(
    $("initiatives-admin-status"),
    "Инициативата е запазена успешно.",
    true
  );

  await loadAdminInitiatives();
  await loadPublicInitiatives();
}

/* =====================================================
   ЧЛЕНОВЕ И ПРАВА
===================================================== */

async function loadMembers() {
  if (!isSuperAdmin()) return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  window.MOS_STATE.members = data || [];

  const select = $("permission-user-select");
  const teamSelect = $("team-user-select");

  [select, teamSelect].forEach(element => {
    if (!element) return;

    const previous = element.value;
    element.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Избери член";
    element.append(placeholder);

    (data || []).forEach(member => {
      const option = document.createElement("option");
      option.value = member.id;
      option.textContent =
        (member.full_name || "Без име") + " – " + member.status;

      element.append(option);
    });

    if (previous) element.value = previous;
  });

  const details = $("selected-member-details");

  if (details) {
    details.replaceChildren();

    (data || []).forEach(member => {
      const line = document.createElement("p");

      line.textContent =
        `${member.full_name || "Без име"} – ${member.role} – ${member.status}`;

      details.append(line);
    });
  }

  const pending = data.filter(member =>
    member.status === "pending"
  ).length;

  if ($("stat-members")) $("stat-members").textContent = data.length;
  if ($("stat-pending")) $("stat-pending").textContent = pending;
}

async function loadMemberPermissions(userId) {
  if (!isSuperAdmin() || !userId) return;

  const { data, error } = await supabaseClient
    .from("mos_user_permissions")
    .select(PERMISSION_KEYS.join(","))
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    showMessage($("permissions-status"), error.message);
    return;
  }

  PERMISSION_KEYS.forEach(key => {
    const checkbox = document.querySelector(
      `[data-permission="${key}"]`
    );

    if (checkbox) {
      checkbox.checked = data?.[key] === true;
    }
  });

  if ($("perm-admin-panel")) {
    $("perm-admin-panel").checked =
      data?.admin_panel_access === true;
  }

  if ($("perm-staff-mail")) {
    $("perm-staff-mail").checked =
      data?.staff_mail_access === true;
  }
}

if ($("permission-user-select")) {
  $("permission-user-select").addEventListener("change", event => {
    loadMemberPermissions(event.target.value);
  });
}

if ($("save-member-permissions")) {
  $("save-member-permissions").addEventListener("click", async () => {
    if (!isSuperAdmin()) {
      showMessage(
        $("permissions-status"),
        "Само главният администратор може да променя права."
      );
      return;
    }

    const userId = $("permission-user-select")?.value;

    if (!userId) {
      showMessage($("permissions-status"), "Избери член.");
      return;
    }

    const record = { user_id: userId };

    PERMISSION_KEYS.forEach(key => {
      const checkbox = document.querySelector(
        `[data-permission="${key}"]`
      );

      if (key === "admin_panel_access" && $("perm-admin-panel")) {
        record[key] = $("perm-admin-panel").checked;
      } else if (key === "staff_mail_access" && $("perm-staff-mail")) {
        record[key] = $("perm-staff-mail").checked;
      } else {
        record[key] = checkbox?.checked === true;
      }
    });

    const { error } = await supabaseClient
      .from("mos_user_permissions")
      .upsert(record, { onConflict: "user_id" });

    if (error) {
      showMessage($("permissions-status"), error.message);
      return;
    }

    showMessage($("permissions-status"), "Правата са запазени.", true);

    if (userId === window.MOS_STATE.user.id) {
      await handleAuthenticatedUser(window.MOS_STATE.user);
    }
  });
}

/* =====================================================
   ОДОБРЯВАНЕ И ОТКАЗ НА ЧЛЕНОВЕ
===================================================== */

async function loadMemberApprovalList() {
  if (!isSuperAdmin()) return;

  const container = $("admin-registrations-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status, created_at")
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  (data || []).forEach(member => {
    const row = createAdminRow(
      member.full_name || "Без име",
      `${member.role} – ${member.status}`
    );

    if (member.status !== "approved") {
      row.append(createAdminButton("Одобри", () => {
        updateMemberStatus(member.id, "approved");
      }));

      row.append(createAdminButton("Откажи", () => {
        updateMemberStatus(member.id, "rejected");
      }));
    }

    container.append(row);
  });
}

async function updateMemberStatus(userId, status) {
  if (!isSuperAdmin()) return;

  const { error } = await supabaseClient
    .from("profiles")
    .update({ status })
    .eq("id", userId);

  if (error) {
    alert("Грешка: " + error.message);
    return;
  }

  await loadMembers();
  await loadMemberApprovalList();
  await loadDashboard();
}

/* =====================================================
   ГАЛЕРИЯ
===================================================== */

async function loadPublicGallery() {
  const container = $("gallery-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_gallery")
    .select("id, title, description, media_urls, created_at, display_order")
    .eq("published", true)
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Галерия:", error);
    container.textContent = "Галерията временно не може да бъде заредена.";
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма публикувани албуми.";
    return;
  }

  data.forEach(album => {
    const card = document.createElement("article");
    card.className = "gallery-album";

    const heading = document.createElement("h3");
    heading.textContent = album.title;

    card.append(heading);

    if (album.description) {
      const description = document.createElement("p");
      description.textContent = album.description;
      card.append(description);
    }

    const mediaBox = document.createElement("div");
    mediaBox.className = "public-media-grid";
    mediaBox.append(renderMediaItems(album.media_urls, album.title));

    card.append(mediaBox);
    container.append(card);
  });
}

async function loadAdminGallery() {
  if (!hasPermission("can_manage_gallery")) return;

  const container = $("admin-gallery-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_gallery")
    .select("*")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма албуми.";
    return;
  }

  data.forEach(album => {
    const row = createAdminRow(
      album.title,
      album.published ? "Публикуван" : "Чернова"
    );

    row.append(createAdminButton("Редактирай", () => {
      $("gallery-title").value = album.title || "";
      $("gallery-description").value = album.description || "";
      $("gallery-published").checked = album.published === true;

      $("admin-gallery-form").dataset.editId = album.id;
      $("admin-gallery-form").dataset.mediaUrls =
        JSON.stringify(normalizeMediaList(album.media_urls));

      $("gallery-media").required = false;

      $("gallery-media-preview")?.replaceChildren(
        renderMediaItems(album.media_urls, album.title)
      );

      showMessage(
        $("gallery-admin-status"),
        "Редактираш албум. Новите файлове ще се добавят към наличните.",
        true
      );
    }));

    row.append(createAdminButton("Изтрий", async () => {
      if (!confirm(`Да изтрия ли албума „${album.title}“?`)) return;

      const { error: deleteError } = await supabaseClient
        .from("mos_gallery")
        .delete()
        .eq("id", album.id);

      if (deleteError) {
        showMessage($("gallery-admin-status"), deleteError.message);
        return;
      }

      await removeMediaFiles(album.media_urls);

      showMessage($("gallery-admin-status"), "Албумът е изтрит.", true);

      await loadAdminGallery();
      await loadPublicGallery();
    }));

    container.append(row);
  });
}

if ($("admin-gallery-form")) {
  $("admin-gallery-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_gallery")) {
      showMessage(
        $("gallery-admin-status"),
        "Нямаш право да управляваш галерията."
      );
      return;
    }

    const form = event.currentTarget;
    const title = $("gallery-title").value.trim();

    if (!title) {
      showMessage($("gallery-admin-status"), "Въведи заглавие на албума.");
      return;
    }

    try {
      const previousMedia = parseStoredMedia(form);
      const newMedia = await uploadMediaFiles("gallery", $("gallery-media"));

      const mediaUrls = [...previousMedia, ...newMedia];

      if (!mediaUrls.length) {
        showMessage(
          $("gallery-admin-status"),
          "Добави поне една снимка или видеоклип."
        );
        return;
      }

      const record = {
        title,
        description: $("gallery-description").value.trim(),
        media_urls: mediaUrls,
        published: $("gallery-published").checked,
        updated_at: new Date().toISOString()
      };

      const editId = form.dataset.editId;

      const result = editId
        ? await supabaseClient.from("mos_gallery").update(record).eq("id", editId)
        : await supabaseClient.from("mos_gallery").insert({
            ...record,
            created_by: window.MOS_STATE.user.id
          });

      if (result.error) {
        showMessage($("gallery-admin-status"), result.error.message);
        return;
      }

      resetEditForm(form, "gallery-media-preview");
      $("gallery-media").required = true;

      showMessage($("gallery-admin-status"), "Албумът е запазен успешно.", true);

      await loadAdminGallery();
      await loadPublicGallery();

    } catch (error) {
      showMessage(
        $("gallery-admin-status"),
        "Неуспешно качване: " + error.message
      );
    }
  });
}

/* =====================================================
   ЕКИП – ПУБЛИЧНА ЧАСТ
===================================================== */

async function loadPublicTeam() {
  const container = $("team-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_member_details")
    .select("user_id, position, phone, avatar_url, bio, is_visible_on_website, display_order")
    .eq("is_visible_on_website", true)
    .order("display_order", { ascending: true });

  if (error) {
    console.error("Екип:", error);
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Информацията за екипа предстои да бъде публикувана.";
    return;
  }

  let profiles = [];

  const ids = data.map(member => member.user_id).filter(Boolean);

  if (ids.length) {
    const result = await supabaseClient
      .from("profiles")
      .select("id, full_name")
      .in("id", ids);

    if (!result.error) {
      profiles = result.data || [];
    }
  }

  data.forEach(member => {
    const profile = profiles.find(item => item.id === member.user_id);

    const card = document.createElement("article");
    card.className = "team-member-card";

    if (member.avatar_url) {
      const image = document.createElement("img");
      image.src = member.avatar_url;
      image.alt = profile?.full_name || "Член на МОС – Сливен";
      image.loading = "lazy";
      card.append(image);
    }

    const name = document.createElement("h3");
    name.textContent = profile?.full_name || "Член на МОС – Сливен";

    const position = document.createElement("p");
    position.textContent = member.position || "";

    const bio = document.createElement("p");
    bio.textContent = member.bio || "";

    card.append(name, position, bio);
    container.append(card);
  });
}

/* =====================================================
   ЕКИП – АДМИНИСТРАЦИЯ
===================================================== */

async function loadTeamAdmin() {
  if (!hasPermission("can_manage_team")) return;

  const { data, error } = await supabaseClient
    .from("mos_member_details")
    .select("*")
    .order("display_order", { ascending: true });

  if (error) {
    console.error(error);
    return;
  }

  const container = $("admin-team-list");
  if (!container) return;

  container.replaceChildren();

  (data || []).forEach(member => {
    const profile = window.MOS_STATE.members.find(
      item => item.id === member.user_id
    );

    const row = createAdminRow(
      profile?.full_name || "Член",
      member.is_visible_on_website ? "Показва се" : "Скрит"
    );

    row.append(createAdminButton("Редактирай", async () => {
      $("team-user-select").value = member.user_id;

      $("team-position").value = member.position || "";
      $("team-phone").value = member.phone || "";
      $("team-avatar").value = member.avatar_url || "";
      $("team-bio").value = member.bio || "";
      $("team-order").value = member.display_order ?? 0;
      $("team-visible").checked = member.is_visible_on_website !== false;

      if ($("team-avatar-preview")) {
        $("team-avatar-preview").replaceChildren();

        if (member.avatar_url) {
          const image = document.createElement("img");
          image.src = member.avatar_url;
          image.alt = "Снимка на член";
          image.style.maxWidth = "180px";
          $("team-avatar-preview").append(image);
        }
      }
    }));

    container.append(row);
  });
}

if ($("team-user-select")) {
  $("team-user-select").addEventListener("change", async event => {
    const userId = event.target.value;
    if (!userId) return;

    const { data, error } = await supabaseClient
      .from("mos_member_details")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      showMessage($("team-admin-status"), error.message);
      return;
    }

    $("team-position").value = data?.position || "";
    $("team-phone").value = data?.phone || "";
    $("team-avatar").value = data?.avatar_url || "";
    $("team-bio").value = data?.bio || "";
    $("team-order").value = data?.display_order ?? 0;
    $("team-visible").checked = data?.is_visible_on_website !== false;

    $("team-avatar-preview")?.replaceChildren();
  });
}

if ($("team-avatar-file")) {
  $("team-avatar-file").addEventListener("change", async () => {
    const file = $("team-avatar-file").files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showMessage($("team-admin-status"), "Избери файл със снимка.");
      $("team-avatar-file").value = "";
      return;
    }

    if (!hasPermission("can_manage_team")) {
      showMessage($("team-admin-status"), "Нямаш право да качваш снимки на екипа.");
      return;
    }

    try {
      const uploaded = await uploadMediaFiles(
        "team",
        $("team-avatar-file"),
        true
      );

      if (uploaded[0]) {
        $("team-avatar").value = uploaded[0].url;

        $("team-avatar-preview")?.replaceChildren(
          renderMediaItems(uploaded, "Снимка на член")
        );

        showMessage($("team-admin-status"), "Снимката е качена.", true);
      }

    } catch (error) {
      showMessage($("team-admin-status"), error.message);
    }
  });
}

if ($("admin-member-details-form")) {
  $("admin-member-details-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_team")) {
      showMessage($("team-admin-status"), "Нямаш право да управляваш екипа.");
      return;
    }

    const userId = $("team-user-select").value;

    if (!userId) {
      showMessage($("team-admin-status"), "Избери член.");
      return;
    }

    const record = {
      user_id: userId,
      position: $("team-position").value.trim(),
      phone: $("team-phone").value.trim(),
      avatar_url: $("team-avatar").value.trim(),
      bio: $("team-bio").value.trim(),
      display_order: Number($("team-order").value) || 0,
      is_visible_on_website: $("team-visible").checked
    };

    const { error } = await supabaseClient
      .from("mos_member_details")
      .upsert(record, { onConflict: "user_id" });

    if (error) {
      showMessage($("team-admin-status"), error.message);
      return;
    }

    showMessage($("team-admin-status"), "Информацията е запазена.", true);

    await loadTeamAdmin();
    await loadPublicTeam();
  });
}

/* =====================================================
   ИЗВЕСТИЯ
===================================================== */

async function loadNotifications() {
  if (!hasPermission("can_view_notifications")) return;

  const container = $("admin-notifications-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_admin_notifications")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Няма известия.";
    return;
  }

  data.forEach(notification => {
    const item = document.createElement("article");
    const title = document.createElement("h4");
    const message = document.createElement("p");
    const date = document.createElement("small");

    title.textContent = notification.title;
    message.textContent = notification.message;

    date.textContent = notification.created_at
      ? new Date(notification.created_at).toLocaleString("bg-BG")
      : "";

    item.append(title, message, date);
    container.append(item);
  });
}

/* =====================================================
   ИСТОРИЯ НА ДЕЙСТВИЯТА – САМО ЧЕТЕНЕ
===================================================== */

async function loadAuditLog() {
  if (!hasPermission("can_view_audit_log")) return;

  const container = $("admin-audit-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("audit_logs")
    .select("id, actor_id, action, target_type, details, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    container.textContent = error.message;
    return;
  }

  container.replaceChildren();

  if (!data?.length) {
    container.textContent = "Все още няма записи в историята.";
    return;
  }

  data.forEach(log => {
    const row = document.createElement("article");
    const title = document.createElement("strong");
    const details = document.createElement("p");
    const date = document.createElement("small");

    title.textContent = log.action || "Действие";

    details.textContent = [
      log.target_type || "",
      typeof log.details === "string"
        ? log.details
        : JSON.stringify(log.details || {})
    ].filter(Boolean).join(" – ");

    date.textContent = log.created_at
      ? new Date(log.created_at).toLocaleString("bg-BG")
      : "";

    row.append(title, details, date);
    container.append(row);
  });
}

/* =====================================================
   НАСТРОЙКИ – ЛОГО, FAVICON И ДАННИ
===================================================== */

function updateFavicon(url) {
  if (!url) return;

  let link = document.querySelector('link[rel="icon"]');

  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }

  link.href = url;
}

function updateSiteLogo(url) {
  if (!url) return;

  document.querySelectorAll(
    "[data-site-logo], #site-logo, .site-logo"
  ).forEach(image => {
    if (image.tagName === "IMG") {
      image.src = url;
    }
  });
}

async function loadSiteSettings() {
  if (!isSuperAdmin()) return;

  const { data, error } = await supabaseClient
    .from("mos_site_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) return;

  const fields = {
    "setting-org-name": "organization_name",
    "setting-description": "site_description",
    "setting-email": "contact_email",
    "setting-phone": "contact_phone",
    "setting-address": "contact_address",
    "setting-facebook": "facebook_url",
    "setting-instagram": "instagram_url",
    "setting-logo": "logo_url",
    "setting-favicon": "favicon_url"
  };

  Object.entries(fields).forEach(([elementId, field]) => {
    if ($(elementId)) {
      $(elementId).value = data[field] || "";
    }
  });

  if ($("setting-maintenance")) {
    $("setting-maintenance").checked =
      data.maintenance_mode === true;
  }

  if (data.logo_url) {
    updateSiteLogo(data.logo_url);

    $("setting-logo-preview")?.replaceChildren(
      renderMediaItems(
        [{ url: data.logo_url, type: "image/" }],
        "Лого"
      )
    );
  }

  if (data.favicon_url) {
    updateFavicon(data.favicon_url);

    $("setting-favicon-preview")?.replaceChildren(
      renderMediaItems(
        [{ url: data.favicon_url, type: "image/" }],
        "Favicon"
      )
    );
  }
}

async function uploadBrandingImage(inputId, folder) {
  const input = $(inputId);

  if (!input?.files?.length) return null;

  const uploaded = await uploadMediaFiles(folder, input, true);

  return uploaded[0]?.url || null;
}

if ($("admin-settings-form")) {
  $("admin-settings-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!isSuperAdmin()) {
      showMessage(
        $("settings-admin-status"),
        "Само главният администратор може да променя настройките."
      );
      return;
    }

    try {
      let logoUrl = $("setting-logo").value.trim() || null;
      let faviconUrl = $("setting-favicon").value.trim() || null;

      const newLogo = await uploadBrandingImage(
        "setting-logo-file",
        "branding"
      );

      const newFavicon = await uploadBrandingImage(
        "setting-favicon-file",
        "branding"
      );

      if (newLogo) logoUrl = newLogo;
      if (newFavicon) faviconUrl = newFavicon;

      const record = {
        id: 1,
        organization_name: $("setting-org-name").value.trim(),
        site_description: $("setting-description").value.trim(),
        contact_email: $("setting-email").value.trim(),
        contact_phone: $("setting-phone").value.trim(),
        contact_address: $("setting-address").value.trim(),
        facebook_url: $("setting-facebook").value.trim(),
        instagram_url: $("setting-instagram").value.trim(),
        logo_url: logoUrl,
        favicon_url: faviconUrl,
        maintenance_mode: $("setting-maintenance").checked,
        updated_by: window.MOS_STATE.user.id
      };

      const { error } = await supabaseClient
        .from("mos_site_settings")
        .upsert(record, { onConflict: "id" });

      if (error) {
        showMessage($("settings-admin-status"), error.message);
        return;
      }

      if (logoUrl) updateSiteLogo(logoUrl);
      if (faviconUrl) updateFavicon(faviconUrl);

      showMessage(
        $("settings-admin-status"),
        "Настройките са запазени успешно.",
        true
      );

    } catch (error) {
      showMessage(
        $("settings-admin-status"),
        "Грешка при качване: " + error.message
      );
    }
  });
}

/* =====================================================
   НАЧАЛНО ТАБЛО
===================================================== */

async function loadDashboard() {
  if (!window.MOS_ACCESS.adminPanel) return;

  const tasks = [];

  if (isSuperAdmin() || hasPermission("can_manage_members")) {
    tasks.push(loadMembers());
    tasks.push(loadMemberApprovalList());
  }

  if (hasPermission("can_manage_news")) {
    tasks.push(loadAdminNews());
  }

  if (hasPermission("can_manage_events")) {
    tasks.push(loadAdminEvents());
  }

  if (hasPermission("can_manage_initiatives")) {
    tasks.push(loadAdminInitiatives());
  }

  if (hasPermission("can_manage_gallery")) {
    tasks.push(loadAdminGallery());
  }

  if (hasPermission("can_manage_team")) {
    tasks.push(loadTeamAdmin());
  }

  if (hasPermission("can_view_notifications")) {
    tasks.push(loadNotifications());
  }

  if (hasPermission("can_view_audit_log")) {
    tasks.push(loadAuditLog());
  }

  if (isSuperAdmin()) {
    tasks.push(loadSiteSettings());
  }

  const [members, pending, news, events] = await Promise.all([
    supabaseClient
      .from("profiles")
      .select("id", { count: "exact", head: true }),

    supabaseClient
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),

    supabaseClient
      .from("mos_posts")
      .select("id", { count: "exact", head: true }),

    supabaseClient
      .from("mos_events")
      .select("id", { count: "exact", head: true })
  ]);

  if ($("stat-members")) {
    $("stat-members").textContent = members.count ?? "–";
  }

  if ($("stat-pending")) {
    $("stat-pending").textContent = pending.count ?? "–";
  }

  if ($("stat-news")) {
    $("stat-news").textContent = news.count ?? "–";
  }

  if ($("stat-events")) {
    $("stat-events").textContent = events.count ?? "–";
  }

  await Promise.all(tasks);
}

/* =====================================================
   ПРОВЕРКА НА СЪЩЕСТВУВАЩА СЕСИЯ
===================================================== */

async function checkExistingSession() {
  showLoggedOutMenu();

  const { data, error } = await supabaseClient.auth.getSession();

  if (error || !data.session) {
    window.MOS_STATE.loading = false;
    return;
  }

  await handleAuthenticatedUser(data.session.user);
}

/* =====================================================
   СТАРТ
===================================================== */

async function startMOS() {
  await checkExistingSession();

  await Promise.all([
    loadNews(),
    loadEvents(),
    loadPublicGallery(),
    loadPublicInitiatives(),
    loadPublicTeam()
  ]);
}

startMOS();
