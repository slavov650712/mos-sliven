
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

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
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
      !permissions.admin_panel_access;
  }

  if ($("staff-mail-nav-link")) {
    $("staff-mail-nav-link").hidden =
      !permissions.staff_mail_access;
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
    return Object.fromEntries(PERMISSION_KEYS.map(key => [key, true]));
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

    await loadNews();
    await loadEvents();

  } catch (error) {
    showLoggedOutMenu();
    showMessage($("login-message"), error.message);
    await supabaseClient.auth.signOut();
  }
}

/* =====================================================
   GOOGLE ВХОД И ИЗХОД
===================================================== */

if ($("google-login")) {
  $("google-login").addEventListener("click", async () => {
    showMessage($("login-message"), "Пренасочваме към Google...", true);

    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: MOS_CONFIG.siteUrl }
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
      alert("Неуспешно излизане.");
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
    setTimeout(() => handleAuthenticatedUser(session.user), 0);
  }
});

/* =====================================================
   НАВИГАЦИЯ В АДМИНИСТРАТИВНИЯ ПАНЕЛ
===================================================== */

function updateAdminNavigation() {
  document.querySelectorAll("[data-admin-section]").forEach(section => {
    const name = section.dataset.adminSection;
    const permissionMap = {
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

    const allowed = !permissionMap[name] || hasPermission(permissionMap[name]);

    if (!allowed) {
      section.hidden = true;
    }
  });

  document.querySelectorAll("[data-admin-tab]").forEach(tab => {
    const name = tab.dataset.adminTab;
    const permissionMap = {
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

    if (permissionMap[name]) {
      tab.hidden = !hasPermission(permissionMap[name]);
    }
  });
}

/* =====================================================
   НОВИНИ
===================================================== */

async function loadNews() {
  const container = $("news-list");
  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("id, title, summary, content, image_url, created_at")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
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

    if (post.image_url) {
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
    container.textContent = "Неуспешно зареждане на новините.";
    return;
  }

  container.replaceChildren();

  (data || []).forEach(post => {
    const item = document.createElement("div");
    item.className = "admin-list-item";

    const title = document.createElement("strong");
    title.textContent = post.title;

    const status = document.createElement("span");
    status.textContent = post.published ? "Публикувана" : "Чернова";

    const edit = document.createElement("button");
    edit.textContent = "Редактирай";
    edit.addEventListener("click", () => {
      $("news-title").value = post.title || "";
      $("news-summary").value = post.summary || "";
      $("news-content").value = post.content || "";
      $("news-image").value = post.image_url || "";
      $("news-published").checked = post.published === true;
      $("admin-news-form").dataset.editId = post.id;
    });

    const remove = document.createElement("button");
    remove.textContent = "Изтрий";
    remove.addEventListener("click", async () => {
      if (!confirm("Сигурен ли си, че искаш да изтриеш тази новина?")) return;

      const { error } = await supabaseClient
        .from("mos_posts")
        .delete()
        .eq("id", post.id);

      if (error) {
        showMessage($("news-admin-status"), error.message);
      } else {
        await loadAdminNews();
        await loadNews();
        showMessage($("news-admin-status"), "Новината е изтрита.", true);
      }
    });

    item.append(title, status, edit, remove);
    container.append(item);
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

    form.reset();
    delete form.dataset.editId;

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
    .select("id, title, description, location, event_date, end_date")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error(error);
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
    container.textContent = "Неуспешно зареждане на събитията.";
    return;
  }

  container.replaceChildren();

  (data || []).forEach(item => {
    const row = document.createElement("div");
    row.className = "admin-list-item";

    const title = document.createElement("strong");
    title.textContent = item.title;

    const edit = document.createElement("button");
    edit.textContent = "Редактирай";
    edit.addEventListener("click", () => {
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
    });

    const remove = document.createElement("button");
    remove.textContent = "Изтрий";
    remove.addEventListener("click", async () => {
      if (!confirm("Да изтрия ли събитието?")) return;

      const { error } = await supabaseClient
        .from("mos_events")
        .delete()
        .eq("id", item.id);

      if (error) {
        showMessage($("events-admin-status"), error.message);
      } else {
        await loadAdminEvents();
        await loadEvents();
        showMessage($("events-admin-status"), "Събитието е изтрито.", true);
      }
    });

    row.append(title, edit, remove);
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

    const editId = form.dataset.editId;
    const query = editId
      ? supabaseClient.from("mos_events").update(record).eq("id", editId)
      : supabaseClient.from("mos_events").insert(record);

    const { error } = await query;

    if (error) {
      showMessage($("events-admin-status"), error.message);
      return;
    }

    form.reset();
    delete form.dataset.editId;

    showMessage($("events-admin-status"), "Събитието е запазено.", true);
    await loadAdminEvents();
    await loadEvents();
  });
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
        (member.full_name || "Без име") +
        " – " + member.status;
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

  const pending = data.filter(member => member.status === "pending").length;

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
    const checkbox = document.querySelector(`[data-permission="${key}"]`);
    if (checkbox) checkbox.checked = data?.[key] === true;
  });

  if ($("perm-admin-panel")) {
    $("perm-admin-panel").checked = data?.admin_panel_access === true;
  }

  if ($("perm-staff-mail")) {
    $("perm-staff-mail").checked = data?.staff_mail_access === true;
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
      showMessage($("permissions-status"), "Само главният администратор може да променя права.");
      return;
    }

    const userId = $("permission-user-select")?.value;
    if (!userId) {
      showMessage($("permissions-status"), "Избери член.");
      return;
    }

    const record = { user_id: userId };

    PERMISSION_KEYS.forEach(key => {
      const checkbox = document.querySelector(`[data-permission="${key}"]`);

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
    const row = document.createElement("div");
    row.className = "admin-list-item";

    const info = document.createElement("span");
    info.textContent =
      `${member.full_name || "Без име"} – ${member.status}`;

    row.append(info);

    if (member.status !== "approved") {
      const approve = document.createElement("button");
      approve.textContent = "Одобри";
      approve.addEventListener("click", () => updateMemberStatus(member.id, "approved"));

      const reject = document.createElement("button");
      reject.textContent = "Откажи";
      reject.addEventListener("click", () => updateMemberStatus(member.id, "rejected"));

      row.append(approve, reject);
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
   ЕКИП
===================================================== */

async function loadTeamAdmin() {
  if (!hasPermission("can_manage_team") && !hasPermission("can_manage_members")) return;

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
    const row = document.createElement("p");
    row.textContent =
      `${member.position || "Член"} – ${member.is_visible_on_website ? "Показва се" : "Скрит"}`;
    container.append(row);
  });
}

if ($("team-user-select")) {
  $("team-user-select").addEventListener("change", async event => {
    const userId = event.target.value;
    if (!userId) return;

    const { data } = await supabaseClient
      .from("mos_member_details")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    $("team-position").value = data?.position || "";
    $("team-phone").value = data?.phone || "";
    $("team-avatar").value = data?.avatar_url || "";
    $("team-bio").value = data?.bio || "";
    $("team-order").value = data?.display_order ?? 0;
    $("team-visible").checked = data?.is_visible_on_website !== false;
  });
}

if ($("admin-member-details-form")) {
  $("admin-member-details-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!hasPermission("can_manage_team") && !hasPermission("can_manage_members")) {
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
    date.textContent = new Date(notification.created_at).toLocaleString("bg-BG");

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

    date.textContent = new Date(log.created_at).toLocaleString("bg-BG");

    row.append(title, details, date);
    container.append(row);
  });
}

/* =====================================================
   ПУБЛИЧНО ЛОГО И ИКОНА НА САЙТА
   Всеки посетител може да ги вижда.
   Промяната им остава само за super_admin.
===================================================== */

let MOS_SITE_SETTINGS_CACHE = {};

function updateSiteLogo(url) {
  if (!url) return;

  document.querySelectorAll("[data-site-logo], #site-logo, .site-logo").forEach(element => {
    if (element.tagName === "IMG") {
      element.src = url;
    } else {
      const image = element.querySelector("img");
      if (image) image.src = url;
    }
  });
}

function updateFavicon(url) {
  if (!url) return;

  let favicon = document.querySelector('link[rel="icon"]#site-favicon') ||
    document.querySelector('link[rel="icon"]');

  if (!favicon) {
    favicon = document.createElement("link");
    favicon.rel = "icon";
    document.head.appendChild(favicon);
  }

  favicon.href = url;
}

async function loadPublicSiteSettings() {
  const { data, error } = await supabaseClient
    .from("mos_site_settings")
    .select("organization_name, site_description, logo_url, favicon_url")
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.warn("Настройките за публичната визия не се заредиха:", error.message);
    return;
  }

  if (!data) return;

  MOS_SITE_SETTINGS_CACHE = { ...data };

  updateSiteLogo(data.logo_url);
  updateFavicon(data.favicon_url);

  if (data.organization_name) {
    document.querySelectorAll("[data-organization-name]").forEach(element => {
      element.textContent = data.organization_name;
    });
  }
}

/* =====================================================
   НАСТРОЙКИ НА САЙТА – САМО ГЛАВЕН АДМИНИСТРАТОР
===================================================== */

async function loadSiteSettings() {
  if (!isSuperAdmin()) return;

  const { data, error } = await supabaseClient
    .from("mos_site_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) return;

  MOS_SITE_SETTINGS_CACHE = { ...data };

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
    if ($(elementId)) $(elementId).value = data[field] || "";
  });

  if ($("setting-maintenance")) {
    $("setting-maintenance").checked = data.maintenance_mode === true;
  }

  updateSiteLogo(data.logo_url);
  updateFavicon(data.favicon_url);
}

if ($("admin-settings-form")) {
  $("admin-settings-form").addEventListener("submit", async event => {
    event.preventDefault();

    if (!isSuperAdmin()) {
      showMessage($("settings-admin-status"), "Само главният администратор може да променя настройките.");
      return;
    }

    const record = {
      id: 1,
      organization_name: $("setting-org-name")?.value.trim() || "",
      site_description: $("setting-description")?.value.trim() || "",
      contact_email: $("setting-email")?.value.trim() || "",
      contact_phone: $("setting-phone")?.value.trim() || "",
      contact_address: $("setting-address")?.value.trim() || "",
      facebook_url: $("setting-facebook")?.value.trim() || "",
      instagram_url: $("setting-instagram")?.value.trim() || "",
      logo_url: $("setting-logo") ? $("setting-logo").value.trim() : (MOS_SITE_SETTINGS_CACHE.logo_url || ""),
      favicon_url: $("setting-favicon") ? $("setting-favicon").value.trim() : (MOS_SITE_SETTINGS_CACHE.favicon_url || ""),
      maintenance_mode: $("setting-maintenance")?.checked === true,
      updated_by: window.MOS_STATE.user.id
    };

    const { error } = await supabaseClient
      .from("mos_site_settings")
      .upsert(record, { onConflict: "id" });

    if (error) {
      showMessage($("settings-admin-status"), error.message);
      return;
    }

    MOS_SITE_SETTINGS_CACHE = { ...MOS_SITE_SETTINGS_CACHE, ...record };
    updateSiteLogo(record.logo_url);
    updateFavicon(record.favicon_url);
    showMessage($("settings-admin-status"), "Настройките са запазени.", true);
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

  if (hasPermission("can_manage_team") || hasPermission("can_manage_members")) {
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
    supabaseClient.from("profiles").select("id", { count: "exact", head: true }),
    supabaseClient.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabaseClient.from("mos_posts").select("id", { count: "exact", head: true }),
    supabaseClient.from("mos_events").select("id", { count: "exact", head: true })
  ]);

  if ($("stat-members")) $("stat-members").textContent = members.count ?? "–";
  if ($("stat-pending")) $("stat-pending").textContent = pending.count ?? "–";
  if ($("stat-news")) $("stat-news").textContent = news.count ?? "–";
  if ($("stat-events")) $("stat-events").textContent = events.count ?? "–";

  await Promise.all(tasks);
}

/* =====================================================
   ЗАРЕЖДАНЕ НА СЕСИЯТА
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

loadPublicSiteSettings();
checkExistingSession();
loadNews();
loadEvents();
