// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "./SignInForm";
import { UserMenu } from "./UserMenu";

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn() },
  setTheme: vi.fn(),
  auth: {
    signIn: { email: vi.fn(), social: vi.fn() },
    signUp: { email: vi.fn() },
    signOut: vi.fn(),
    deleteUser: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme: mocks.setTheme }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: mocks.auth }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const { auth, router } = mocks;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  for (const fn of [auth.signIn.email, auth.signIn.social, auth.signUp.email, auth.deleteUser]) {
    fn.mockResolvedValue({ error: null });
  }
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("SignInForm", () => {
  const email = { google: false, apple: false, emailPassword: true };
  const submit = (name: string) => screen.getByRole("button", { name });

  async function fill(methods = email) {
    const user = userEvent.setup();
    render(<SignInForm methods={methods} next="/maps/new" />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "test-password");
    return user;
  }

  it("signs in and goes to the requested page", async () => {
    const user = await fill();
    await user.click(submit("Sign in"));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/maps/new"));
    expect(auth.signIn.email).toHaveBeenCalledWith({ email: "ada@example.com", password: "test-password" });
  });

  it("shows why sign-in failed and lets the user retry", async () => {
    auth.signIn.email.mockResolvedValue({ error: { message: "Invalid email or password" } });
    const user = await fill();
    await user.click(submit("Sign in"));

    expect(await screen.findByText("Invalid email or password")).toBeTruthy();
    expect(submit("Sign in")).toHaveProperty("disabled", false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("creates an account once the passwords match", async () => {
    const user = userEvent.setup();
    render(<SignInForm methods={email} next="/" />);
    await user.click(screen.getByRole("tab", { name: "Create account" }));
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "test-password");
    await user.type(screen.getByLabelText("Confirm password"), "test-passwor");
    expect(screen.getByText("Passwords don’t match.")).toBeTruthy();
    await user.click(submit("Create account"));
    expect(auth.signUp.email).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Confirm password"), "d");
    await user.click(submit("Create account"));
    // With no name given, the start of the email is used
    expect(auth.signUp.email).toHaveBeenCalledWith({
      name: "ada",
      email: "ada@example.com",
      password: "test-password",
    });
  });

  it("toggles password visibility", async () => {
    const user = await fill();
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveProperty("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(screen.getByLabelText("Password")).toHaveProperty("type", "password");
  });

  it.each([
    ["Google", "google"],
    ["Apple", "apple"],
  ])("starts %s sign-in and reports failure", async (label, provider) => {
    auth.signIn.social.mockResolvedValue({ error: {} });
    render(<SignInForm methods={{ google: true, apple: true, emailPassword: false }} next="/x" />);
    expect(screen.queryByLabelText("Email")).toBeNull();
    await userEvent.click(submit(`Continue with ${label}`));

    expect(auth.signIn.social).toHaveBeenCalledWith({ provider, callbackURL: "/x" });
    expect(await screen.findByText("Sign-in failed")).toBeTruthy();
  });
});

describe("UserMenu", () => {
  async function open() {
    const user = userEvent.setup();
    render(<UserMenu name="ada lovelace" email="ada@example.com" />);
    expect(screen.getByText("AL")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Account menu for ada lovelace" }));
    return user;
  }

  it("signs out and returns home", async () => {
    const user = await open();
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("changes the theme", async () => {
    const user = await open();
    screen.getByRole("menuitem", { name: "Theme" }).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemradio", { name: "Light" }));
    expect(mocks.setTheme).toHaveBeenCalledWith("light");
  });

  it("deletes the account only after confirmation", async () => {
    const user = await open();
    await user.click(screen.getByRole("menuitem", { name: "Delete account" }));
    expect(auth.deleteUser).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete account" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
    expect(auth.deleteUser).toHaveBeenCalled();
  });

  it("stays put if deleting the account fails", async () => {
    auth.deleteUser.mockResolvedValue({ error: { message: "Session too old" } });
    const user = await open();
    await user.click(screen.getByRole("menuitem", { name: "Delete account" }));
    await user.click(screen.getByRole("button", { name: "Delete account" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Session too old"));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });
});
