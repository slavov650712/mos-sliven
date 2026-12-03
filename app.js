
/* =========================================
   МОС – СЛИВЕН
   Основна система за вход и достъп
========================================= */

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

// =========================================
// ПРАВА ЗА ДОСТЪП
// =========================================

window.MOS_ACCESS = {
  adminPanel: false,
  staffMail: false
};

// =========================================
// ЕЛЕМЕНТИ ОТ САЙТА
// =========================================

const loginNavLink = document.getElementById("login-nav-link");
const userMenu = document.getElementById("user-menu");
const loggedUserName = document.getElementById("logged-user-name");

const logoutButton = document.getElementById("logout-button");
const googleLoginButton = document.getElementById("google-login");

const adminPanelLink =
  document.getElementById("admin-panel-nav-link");

const staffMailLink =
  document.getElementById("staff-mail-nav-link");

const loginMessage =
  document.getElementById("login-message");

// =========================================
// ПОМОЩНИ ФУНКЦИИ
// =========================================

function showMessage(element, message, success = false) {
  if (!element) return;

  element.textContent = message;
  element.style.color = success ? "#16803c" : "#c62828";
}

function showLoggedOutMenu() {
  if (loginNavLink) loginNavLink.hidden = false;
  if (userMenu) userMenu.hidden = true;

  if (adminPanelLink) adminPanelLink.hidden = true;
  if (staffMailLink) staffMailLink.hidden = true;

  window.MOS_ACCESS = {
    adminPanel: false,
    staffMail: false
  };
}

function showLoggedInMenu(user, profile, permissions) {
  if (loginNavLink) loginNavLink.hidden = true;
  if (userMenu) userMenu.hidden = false;

  if (loggedUserName) {
    loggedUserName.textContent =
      profile.full_name ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email ||
      "Потребител";
  }

  window.MOS_ACCESS = {
    adminPanel: permissions.adminPanel,
    staffMail: permissions.staffMail
  };

  if (adminPanelLink) {
    adminPanelLink.hidden = !permissions.adminPanel;
  }

  if (staffMailLink) {
    staffMailLink.hidden = !permissions.staffMail;
  }
}

// =========================================
// ПРОВЕРКА НА ПРОФИЛА
// =========================================

async function getApprovedProfile(user) {
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error(
      "Не успяхме да проверим профила. Опитай отново."
    );
  }

  if (!profile) {
    throw new Error(
      "Не е намерен профилът ти. Свържи се с главния администратор."
    );
  }

  if (profile.status !== "approved") {
    throw new Error(
      "Профилът ти все още чака одобрение от главния администратор."
    );
  }

  return profile;
}

// =========================================
// ЗАРЕЖДАНЕ НА ИНДИВИДУАЛНИТЕ ПРАВА
// =========================================

async function getUserPermissions(profile) {

  // Главният администратор има пълен достъп.
  if (profile.role === "super_admin") {
    return {
      adminPanel: true,
      staffMail: true
    };
  }

  // За всички останали достъпът е забранен,
  // докато не бъде изрично разрешен.
  const permissions = {
    adminPanel: false,
    staffMail: false
  };

  /*
    Предстои да създадем таблицата
    mos_user_permissions в Supabase.

    Тя ще съдържа:
    - user_id
    - admin_panel_access
    - staff_mail_access

    Ако таблицата още не съществува,
    достъпът остава забранен.
  */

  try {
    const { data, error } = await supabaseClient
      .from("mos_user_permissions")
      .select("admin_panel_access, staff_mail_access")
      .eq("user_id", profile.id)
      .maybeSingle();

    if (error) {
      console.warn(
        "Индивидуалните права още не са настроени:",
        error.message
      );

      return permissions;
    }

    if (data) {
      permissions.adminPanel =
        data.admin_panel_access === true;

      permissions.staffMail =
        data.staff_mail_access === true;
    }

  } catch (error) {
    console.error("Грешка при проверка на правата:", error);
  }

  return permissions;
}

// =========================================
// ОБРАБОТКА НА ВЛЕЗЛИЯ ПОТРЕБИТЕЛ
// =========================================

async function handleAuthenticatedUser(user) {
  if (!user) {
    showLoggedOutMenu();
    return;
  }

  try {
    const profile = await getApprovedProfile(user);

    const permissions = await getUserPermissions(profile);

    showLoggedInMenu(user, profile, permissions);

    showMessage(
      loginMessage,
      "Успешно влизане!",
      true
    );

  } catch (error) {
    showLoggedOutMenu();

    showMessage(
      loginMessage,
      error.message
    );

    await supabaseClient.auth.signOut();
  }
}

// =========================================
// ВХОД С GOOGLE
// =========================================

if (googleLoginButton) {
  googleLoginButton.addEventListener("click", async () => {

    showMessage(
      loginMessage,
      "Пренасочваме те към Google...",
      true
    );

    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: MOS_CONFIG.siteUrl
      }
    });

    if (error) {
      showMessage(
        loginMessage,
        "Неуспешно влизане с Google: " + error.message
      );
    }
  });
}

// =========================================
// ИЗХОД ОТ ПРОФИЛА
// =========================================

if (logoutButton) {
  logoutButton.addEventListener("click", async () => {

    const { error } = await supabaseClient.auth.signOut();

    if (error) {
      alert("Възникна проблем при излизането.");
      return;
    }

    showLoggedOutMenu();

    const homeLink = document.querySelector(
      '[data-page="начало"]'
    );

    if (homeLink) {
      homeLink.click();
    }
  });
}

// =========================================
// ПРОВЕРКА ПРИ ЗАРЕЖДАНЕ НА САЙТА
// =========================================

async function checkExistingSession() {

  showLoggedOutMenu();

  const { data, error } =
    await supabaseClient.auth.getSession();

  if (error || !data.session) {
    return;
  }

  await handleAuthenticatedUser(data.session.user);
}

// =========================================
// СЛЕДЕНЕ НА СЕСИЯТА
// =========================================

supabaseClient.auth.onAuthStateChange(
  (event, session) => {

    if (event === "SIGNED_OUT") {
      showLoggedOutMenu();
      return;
    }

    if (event === "SIGNED_IN" && session?.user) {
      // Изпълняваме проверката след приключване
      // на текущото събитие за автентикация.
      setTimeout(() => {
        handleAuthenticatedUser(session.user);
      }, 0);
    }
  }
);

// =========================================
// ЗАРЕЖДАНЕ НА НОВИНИ
// =========================================

async function loadNews() {

  const container =
    document.getElementById("news-list");

  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("id, title, summary, content, image_url, created_at")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Грешка при зареждане на новините:", error);
    return;
  }

  container.replaceChildren();

  if (!data || data.length === 0) {
    container.textContent =
      "Все още няма публикувани новини.";

    return;
  }

  data.forEach((post) => {

    const article = document.createElement("article");
    const heading = document.createElement("h3");
    const paragraph = document.createElement("p");

    heading.textContent = post.title;

    paragraph.textContent =
      post.summary || post.content || "";

    article.append(heading, paragraph);

    if (post.image_url) {
      const image = document.createElement("img");

      image.src = post.image_url;
      image.alt = post.title;
      image.loading = "lazy";

      article.prepend(image);
    }

    container.appendChild(article);
  });
}

// =========================================
// ЗАРЕЖДАНЕ НА СЪБИТИЯ
// =========================================

async function loadEvents() {

  const container =
    document.getElementById("events-list");

  if (!container) return;

  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("id, title, description, location, event_date, end_date")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Грешка при зареждане на събитията:", error);
    return;
  }

  container.replaceChildren();

  if (!data || data.length === 0) {
    container.textContent =
      "Все още няма публикувани събития.";

    return;
  }

  data.forEach((item) => {

    const article = document.createElement("article");
    const heading = document.createElement("h3");
    const description = document.createElement("p");
    const details = document.createElement("p");

    heading.textContent = item.title;

    description.textContent =
      item.description || "";

    const date = item.event_date
      ? new Date(item.event_date).toLocaleString("bg-BG")
      : "";

    details.textContent = [
      date,
      item.location
    ].filter(Boolean).join(" • ");

    article.append(
      heading,
      description,
      details
    );

    container.appendChild(article);
  });
}

// =========================================
// СТАРТИРАНЕ НА САЙТА
// =========================================

checkExistingSession();

loadNews();

loadEvents();
