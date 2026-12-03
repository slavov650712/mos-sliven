
const MOS_CONFIG = {
  supabaseUrl: "https://yxjacpegrooryrsnbptv.supabase.co",
  supabaseKey: "sb_publishable_SavU3vEukEZYZ4peMZmO0Q_rbQ9NSLZ",
  siteUrl: "https://mos-sliven.slavov650712.workers.dev",
  adminEmail: "slavov650712@gmail.com",
  organizationDomain: "mossliven.com",
  notificationFunction:
    "https://yxjacpegrooryrsnbptv.supabase.co/functions/v1/mos-admin-notifications"
};

const supabaseClient = window.supabase.createClient(
  MOS_CONFIG.supabaseUrl,
  MOS_CONFIG.supabaseKey
);

// Елементи от сайта
const loginForm = document.getElementById("login-form");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const loginMessage = document.getElementById("login-message");

const googleLoginButton = document.getElementById("google-login");
const logoutButton = document.getElementById("logout-button");
const loginNavLink = document.getElementById("login-nav-link");

const userMenu = document.getElementById("user-menu");
const loggedUserName = document.getElementById("logged-user-name");

const forgotPasswordButton =
  document.getElementById("forgot-password");

const resetPasswordForm =
  document.getElementById("reset-password-form");

const resetEmailInput =
  document.getElementById("reset-email");

const resetMessage =
  document.getElementById("reset-message");

const cancelResetButton =
  document.getElementById("cancel-reset");

// Съобщения
function showMessage(element, message, success = false) {
  if (!element) return;

  element.textContent = message;
  element.style.color = success ? "#16803c" : "#c62828";
}

// Показване на менюто за излязъл потребител
function showLoggedOutMenu() {
  if (userMenu) userMenu.hidden = true;
  if (loginNavLink) loginNavLink.hidden = false;
}

// Показване на името и бутона Изход
function showLoggedInMenu(user, profile) {
  if (loginNavLink) loginNavLink.hidden = true;
  if (userMenu) userMenu.hidden = false;

  if (loggedUserName) {
    const name =
      profile?.full_name ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email ||
      "Потребител";

    loggedUserName.textContent = name;
  }
}

// Проверка дали профилът е одобрен
async function getApprovedProfile(user) {
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("Не успяхме да проверим профила ти.");
  }

  if (!profile) {
    throw new Error(
      "Не е намерен профил. Моля, свържи се с главния администратор."
    );
  }

  if (profile.status !== "approved") {
    throw new Error(
      "Профилът ти все още чака одобрение от главния администратор."
    );
  }

  return profile;
}

// Проверка на влезлия потребител
async function handleAuthenticatedUser(user) {
  if (!user) {
    showLoggedOutMenu();
    return;
  }

  try {
    const profile = await getApprovedProfile(user);

    showLoggedInMenu(user, profile);

    if (loginMessage) {
      showMessage(
        loginMessage,
        "Успешно влизане!",
        true
      );
    }

  } catch (error) {
    showLoggedOutMenu();

    await supabaseClient.auth.signOut();

    if (loginMessage) {
      showMessage(loginMessage, error.message);
    }
  }
}

// Влизане с имейл и парола
if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;

    if (!email || !password) {
      showMessage(
        loginMessage,
        "Моля, попълни имейла и паролата."
      );
      return;
    }

    const allowedEmail =
      email === MOS_CONFIG.adminEmail ||
      email.endsWith("@" + MOS_CONFIG.organizationDomain);

    if (!allowedEmail) {
      showMessage(
        loginMessage,
        "За вход с имейл и парола използвай служебен имейл @mossliven.com или имейла на главния администратор. За други Google профили използвай бутона Google."
      );
      return;
    }

    showMessage(loginMessage, "Проверяваме данните...", true);

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      showMessage(
        loginMessage,
        "Грешен имейл или парола."
      );
      return;
    }

    await handleAuthenticatedUser(data.user);
  });
}

// Влизане с Google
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

// Излизане от профила
if (logoutButton) {
  logoutButton.addEventListener("click", async () => {
    const { error } = await supabaseClient.auth.signOut();

    if (error) {
      alert("Възникна проблем при излизането.");
      return;
    }

    showLoggedOutMenu();

    if (loginMessage) {
      showMessage(loginMessage, "Успешно излезе от профила си.", true);
    }

    const homeLink = document.querySelector('[data-page="начало"]');

    if (homeLink) {
      homeLink.click();
    }
  });
}

// Показване на формата за забравена парола
if (forgotPasswordButton) {
  forgotPasswordButton.addEventListener("click", () => {
    if (resetPasswordForm) {
      resetPasswordForm.hidden = false;
    }

    if (loginForm) {
      loginForm.hidden = true;
    }

    if (loginMessage) {
      loginMessage.textContent = "";
    }
  });
}

// Отказ от възстановяване на парола
if (cancelResetButton) {
  cancelResetButton.addEventListener("click", () => {
    if (resetPasswordForm) {
      resetPasswordForm.hidden = true;
    }

    if (loginForm) {
      loginForm.hidden = false;
    }

    if (resetMessage) {
      resetMessage.textContent = "";
    }
  });
}

// Заявка за възстановяване на парола
if (resetPasswordForm) {
  resetPasswordForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = resetEmailInput.value.trim().toLowerCase();

    if (!email) {
      showMessage(resetMessage, "Въведи имейл адрес.");
      return;
    }

    showMessage(
      resetMessage,
      "Изпращаме заявката...",
      true
    );

    // Изпращане на заявка към Supabase
    const { error } = await supabaseClient.auth.resetPasswordForEmail(
      email,
      {
        redirectTo: MOS_CONFIG.siteUrl
      }
    );

    if (error) {
      showMessage(
        resetMessage,
        "Не успяхме да изпратим заявката. Опитай отново."
      );
      return;
    }

    // Записване на уведомление за администратора
    try {
      await supabaseClient.functions.invoke(
        "mos-admin-notifications",
        {
          body: { email }
        }
      );
    } catch (notificationError) {
      console.error(
        "Грешка при уведомяването на администратора:",
        notificationError
      );
    }

    showMessage(
      resetMessage,
      "Ако адресът е регистриран, ще получиш инструкции за възстановяване на паролата.",
      true
    );
  });
}

// Промяна на паролата след отваряне на линка
function createPasswordUpdateForm() {
  if (document.getElementById("password-update-form")) return;

  const container =
    document.querySelector("#page-вход") ||
    document.querySelector("main");

  if (!container) return;

  const form = document.createElement("form");
  form.id = "password-update-form";

  form.innerHTML = `
    <h2>Създай нова парола</h2>

    <label for="new-password">Нова парола</label>
    <input
      id="new-password"
      type="password"
      minlength="8"
      required
      autocomplete="new-password"
    >

    <label for="confirm-password">Повтори паролата</label>
    <input
      id="confirm-password"
      type="password"
      minlength="8"
      required
      autocomplete="new-password"
    >

    <button type="submit">Запази новата парола</button>

    <p id="password-update-message"></p>
  `;

  container.appendChild(form);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const newPassword =
      document.getElementById("new-password").value;

    const confirmPassword =
      document.getElementById("confirm-password").value;

    const message =
      document.getElementById("password-update-message");

    if (newPassword.length < 8) {
      showMessage(
        message,
        "Паролата трябва да съдържа поне 8 символа."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      showMessage(message, "Паролите не съвпадат.");
      return;
    }

    const { error } = await supabaseClient.auth.updateUser({
      password: newPassword
    });

    if (error) {
      showMessage(
        message,
        "Не успяхме да променим паролата."
      );
      return;
    }

    showMessage(
      message,
      "Паролата е променена успешно!",
      true
    );
  });
}

// Следене на състоянието на профила
supabaseClient.auth.onAuthStateChange(
  async (event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      createPasswordUpdateForm();

      const pageLink = document.querySelector('[data-page="вход"]');

      if (pageLink) pageLink.click();
      return;
    }

    if (event === "SIGNED_OUT") {
      showLoggedOutMenu();
      return;
    }

    if (event === "SIGNED_IN" && session?.user) {
      await handleAuthenticatedUser(session.user);
    }
  }
);

// Проверка дали вече има активна сесия
async function checkExistingSession() {
  showLoggedOutMenu();

  const { data, error } = await supabaseClient.auth.getSession();

  if (error || !data.session) {
    return;
  }

  await handleAuthenticatedUser(data.session.user);
}

// Зареждане на новините
async function loadNews() {
  const container = document.getElementById("news-list");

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
    container.textContent = "Все още няма публикувани новини.";
    return;
  }

  data.forEach((post) => {
    const article = document.createElement("article");
    const heading = document.createElement("h3");
    const paragraph = document.createElement("p");

    heading.textContent = post.title;
    paragraph.textContent = post.summary || post.content || "";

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

// Зареждане на събитията
async function loadEvents() {
  const container = document.getElementById("events-list");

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
    container.textContent = "Все още няма публикувани събития.";
    return;
  }

  data.forEach((item) => {
    const article = document.createElement("article");
    const heading = document.createElement("h3");
    const description = document.createElement("p");
    const details = document.createElement("p");

    heading.textContent = item.title;
    description.textContent = item.description || "";

    const date = item.event_date
      ? new Date(item.event_date).toLocaleString("bg-BG")
      : "";

    details.textContent = [date, item.location]
      .filter(Boolean)
      .join(" • ");

    article.append(heading, description, details);
    container.appendChild(article);
  });
}

// Стартиране на сайта
checkExistingSession();
loadNews();
loadEvents();
