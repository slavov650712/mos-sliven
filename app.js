
/* МОС – Сливен | Supabase Authentication */

const MOS_CONFIG = {
  supabaseUrl: "https://yxjacpegrooryrsnbptv.supabase.co",
  supabaseAnonKey: "sb_publishable_SavU3vEukEZYZ4peMZmO0Q_rbQ9NSLZ",
  allowedDomain: "mossliven.com",
  adminEmail: "slavov650712@gmail.com",
  siteUrl: "https://mos-sliven.slavov650712.workers.dev"
};

const supabaseClient = window.supabase.createClient(
  MOS_CONFIG.supabaseUrl,
  MOS_CONFIG.supabaseAnonKey
);

const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");
const resetForm = document.getElementById("reset-password-form");
const resetMessage = document.getElementById("reset-message");
const googleButton = document.getElementById("google-login");
const forgotButton = document.getElementById("forgot-password");
const cancelResetButton = document.getElementById("cancel-reset");

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function isAllowedEmail(email) {
  const normalized = normalizeEmail(email);

  return (
    normalized === MOS_CONFIG.adminEmail ||
    normalized.endsWith("@" + MOS_CONFIG.allowedDomain)
  );
}

function showLoginMessage(message, isError = true) {
  if (!loginMessage) return;

  loginMessage.textContent = message;
  loginMessage.style.color = isError ? "#c0392b" : "#16803c";
}

function showResetMessage(message, isError = true) {
  if (!resetMessage) return;

  resetMessage.textContent = message;
  resetMessage.style.color = isError ? "#c0392b" : "#16803c";
}

async function getApprovedProfile(user) {
  if (!user || !user.id) {
    throw new Error("Не успяхме да открием потребителския профил.");
  }

  const email = normalizeEmail(user.email);

  if (!isAllowedEmail(email)) {
    await supabaseClient.auth.signOut();
    throw new Error(
      "Използвай служебен имейл @mossliven.com или одобрения Gmail на главния администратор."
    );
  }

  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("full_name, role, status")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    await supabaseClient.auth.signOut();
    throw new Error(
      "Няма открит профил за този акаунт. Свържи се с главния администратор."
    );
  }

  if (profile.status !== "approved") {
    await supabaseClient.auth.signOut();
    throw new Error(
      "Профилът ти все още не е одобрен от администратора."
    );
  }

  return profile;
}

/* Вход с имейл и парола */

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = normalizeEmail(
      document.getElementById("email").value
    );
    const password = document.getElementById("password").value;

    if (!isAllowedEmail(email)) {
      showLoginMessage(
        "Използвай служебен имейл @mossliven.com или одобрения Gmail на главния администратор."
      );
      return;
    }

    showLoginMessage("Влизане...", false);

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      showLoginMessage("Грешка при вход: " + error.message);
      return;
    }

    try {
      const profile = await getApprovedProfile(data.user);

      showLoginMessage(
        "Здравей, " + (profile.full_name || email) +
        "! Успешно влизане.",
        false
      );

      console.log("Влязъл потребител:", profile.full_name, profile.role);
    } catch (profileError) {
      showLoginMessage(profileError.message);
    }
  });
}

/* Вход с Google */

if (googleButton) {
  googleButton.addEventListener("click", async () => {
    showLoginMessage("Отваряне на Google...", false);

    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: MOS_CONFIG.siteUrl
      }
    });

    if (error) {
      showLoginMessage("Грешка при Google вход: " + error.message);
    }
  });
}

/* Показване на формата за забравена парола */

if (forgotButton && resetForm) {
  forgotButton.addEventListener("click", () => {
    resetForm.hidden = false;
    loginForm.hidden = true;
    showResetMessage("");
  });
}

if (cancelResetButton && resetForm) {
  cancelResetButton.addEventListener("click", () => {
    resetForm.hidden = true;
    loginForm.hidden = false;
    showLoginMessage("");
  });
}

/* Заявка за известие до администратора и изпращане на линк */

if (resetForm) {
  resetForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = normalizeEmail(
      document.getElementById("reset-email").value
    );

    if (!isAllowedEmail(email)) {
      showResetMessage(
        "Въведи служебен имейл @mossliven.com или одобрения Gmail на главния администратор."
      );
      return;
    }

    showResetMessage("Обработка на заявката...", false);

    try {
      /* Записване на заявката в административните известия */

      const { data: notificationData, error: notificationError } =
        await supabaseClient.functions.invoke(
          "mos-admin-notifications",
          {
            body: { email }
          }
        );

      if (notificationError) {
        console.error(
          "Грешка при административното известие:",
          notificationError
        );

        showResetMessage(
          "Не успяхме да запишем заявката за администратора. Линкът за възстановяване няма да бъде изпратен. Опитай отново."
        );
        return;
      }

      if (!notificationData || !notificationData.success) {
        showResetMessage(
          "Не успяхме да обработим заявката. Опитай отново."
        );
        return;
      }

      /* Изпращане на стандартния линк от Supabase */

      const { error: resetError } =
        await supabaseClient.auth.resetPasswordForEmail(
          email,
          {
            redirectTo: MOS_CONFIG.siteUrl
          }
        );

      if (resetError) {
        console.error("Грешка при изпращане на линк:", resetError);

        showResetMessage(
          "Заявката е записана, но изпращането на линка не успя. Провери настройките на Supabase Auth."
        );
        return;
      }

      showResetMessage(
        "Ако адресът е регистриран, ще получиш линк за възстановяване. Провери и папка Спам.",
        false
      );

      resetForm.reset();

    } catch (error) {
      console.error("Грешка при възстановяване на парола:", error);

      showResetMessage(
        "Възникна техническа грешка. Опитай отново по-късно."
      );
    }
  });
}

/* Форма за задаване на нова парола */

function showNewPasswordForm() {
  if (document.getElementById("password-update-form")) return;

  const container = document.querySelector(".login-section");
  if (!container) return;

  const form = document.createElement("form");
  form.id = "password-update-form";

  form.innerHTML = `
    <h3>Задаване на нова парола</h3>

    <label for="new-password">Нова парола</label>
    <input id="new-password" type="password"
      minlength="8" required
      placeholder="Минимум 8 символа">

    <label for="confirm-password">Повтори новата парола</label>
    <input id="confirm-password" type="password"
      minlength="8" required
      placeholder="Повтори паролата">

    <button class="button button-primary" type="submit">
      Запази новата парола
    </button>

    <p id="password-update-message" role="status"></p>
  `;

  container.appendChild(form);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const password = document.getElementById("new-password").value;
    const confirmation = document.getElementById("confirm-password").value;
    const message = document.getElementById("password-update-message");

    if (password.length < 8) {
      message.textContent = "Паролата трябва да е поне 8 символа.";
      return;
    }

    if (password !== confirmation) {
      message.textContent = "Двете пароли не съвпадат.";
      return;
    }

    message.textContent = "Запазване...";

    const { error } = await supabaseClient.auth.updateUser({
      password
    });

    if (error) {
      message.textContent = "Грешка: " + error.message;
      return;
    }

    message.textContent =
      "Паролата е сменена успешно. Вече можеш да влезеш с нея.";

    form.reset();
  });
}

/* Разпознаване на линк за възстановяване */

supabaseClient.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    showNewPasswordForm();

    if (loginForm) loginForm.hidden = true;
    if (resetForm) resetForm.hidden = true;
  }
});

/* Проверка за вече активна сесия */

async function checkExistingSession() {
  const { data, error } = await supabaseClient.auth.getSession();

  if (error || !data.session) return;

  try {
    const profile = await getApprovedProfile(data.session.user);

    console.log(
      "Влязъл потребител:",
      profile.full_name,
      profile.role
    );
  } catch (profileError) {
    showLoginMessage(profileError.message);
  }
}

/* Зареждане на новините */

async function loadNews() {
  const { data, error } = await supabaseClient
    .from("mos_posts")
    .select("id, title, summary, content, created_at")
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Грешка при новините:", error.message);
    return [];
  }

  return data || [];
}

/* Зареждане на събитията */

async function loadEvents() {
  const { data, error } = await supabaseClient
    .from("mos_events")
    .select("id, title, description, location, event_date")
    .eq("published", true)
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Грешка при събитията:", error.message);
    return [];
  }

  return data || [];
}

checkExistingSession();
