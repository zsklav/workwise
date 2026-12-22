import { useState, type FormEvent } from "react";
import { api, message, setSession } from "./api";
import { ErrorNotice, Modal } from "./ui";
import type { Tokens, User } from "./types";

export default function Auth({
  close,
  signedIn,
}: {
  close: () => void;
  signedIn: (user: User) => void;
}) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const username = String(data.get("username"));
    const password = String(data.get("password"));
    setBusy(true);
    setError("");
    try {
      if (signup)
        await api("/auth/signup", {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
      const tokens = await api<Tokens>("/auth/login", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          username,
          password,
        }),
      });
      setSession(tokens);
      const user = await api<User>("/auth/me", {}, true);
      signedIn(user);
    } catch (error) {
      setSession(null);
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={signup ? "Your next chapter starts here." : "Welcome back."}
      close={close}
    >
      <p className="modal-description">
        {signup
          ? "Create an account to apply for roles or build your team."
          : "Sign in to keep your job search moving."}
      </p>
      <form onSubmit={submit} className="stack-form">
        <label>
          Username
          <input
            name="username"
            autoComplete="username"
            required
            minLength={signup ? 3 : 1}
            maxLength={50}
            pattern={signup ? "[a-z0-9_]+" : undefined}
            placeholder={
              signup
                ? "Lowercase letters, numbers, underscores"
                : "Your username"
            }
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={signup ? "new-password" : "current-password"}
            required
            minLength={signup ? 15 : 1}
            maxLength={128}
            placeholder={signup ? "At least 15 characters" : "Your password"}
          />
        </label>
        {signup && (
          <p className="field-hint">
            Use a long passphrase: 15–128 characters.
          </p>
        )}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <button className="button primary full" disabled={busy}>
          {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="auth-switch">
        {signup ? "Already have an account?" : "New to WorkWise?"}{" "}
        <button
          onClick={() => {
            setSignup(!signup);
            setError("");
          }}
        >
          {signup ? "Sign in" : "Create an account"}
        </button>
      </p>
    </Modal>
  );
}
