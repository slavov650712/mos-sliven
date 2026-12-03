
/* МОС – Сливен | Supabase Configuration */

const MOS_CONFIG = {
  supabaseUrl: "https://yxjacpegrooryrsnbptv.supabase.co",
  supabaseAnonKey: "sb_publishable_SavU3vEukEZYZ4peMZmO0Q_rbQ9NSLZ",
  allowedDomain: "mossliven.com"
};

const supabaseClient = window.supabase.createClient(
  MOS_CONFIG.supabaseUrl,
  MOS_CONFIG.supabaseAnonKey
);

const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");

function isOrganizationEmail(email) {
  return email.trim().toLowerCase().endsWith(
    "@" + MOS_CONFIG.allowedDomain
  );
}

function showLoginMessage(message, isError = true) {
  if (!loginMessage) return;

  loginMessage.textContent = message;
  loginMessage.style.color = isError ? "#c0392b" : "#16803c";
}

async function signInWithEmail(email, password) {
  if (!isOrganizationEmail(email)) {
    throw new Error("Използвай служебен имейл @mossliven.com.");
  }

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password
  });

  if (error) throw error;

  const { data: profile, error: profileError } = await supabaseClient
    .from("profiles")
    .select("full_name, role, status")
    .eq("id", data.user.id)
    .single();

  if (profileError || !profile || profile.status !== "approved") {
    await supabaseClient.auth.signOut();
    throw new Error("Профилът ти все още не е одобрен от администратора.");
  }

  return profile;
}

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

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;

    showLoginMessage("Влизане...");

    try {
      const profile = await signInWithEmail(email, password);

      showLoginMessage(
        "Здравей, " + (profile.full_name || email) +
        "! Успешно влизане.",
        false
      );
    } catch (error) {
      showLoginMessage(error.message);
    }
  });
}

async function checkExistingSession() {
  const { data } = await supabaseClient.auth.getSession();

  if (!data.session) return;

  const { data: profile } = await supabaseClient
    .from("profiles")
    .select("full_name, role, status")
    .eq("id", data.session.user.id)
    .single();

  if (!profile || profile.status !== "approved") {
    await supabaseClient.auth.signOut();
    return;
  }

  console.log("Влязъл потребител:", profile.full_name, profile.role);
}

checkExistingSession();
