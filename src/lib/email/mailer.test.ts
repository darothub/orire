import { createServer, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

const message = {
  to: "candidate@example.test",
  subject: "Synthetic Orire message",
  html: "<p>Example message</p>",
  text: "Example message",
  replyTo: "support@example.test",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.clearAllMocks();
});

describe("transactional mail transport", () => {
  it("uses the configured Resend transport and preserves the message", async () => {
    vi.stubEnv("RESEND_API_KEY", "synthetic-key");
    vi.stubEnv("EMAIL_FROM", "Orire <sender@example.test>");
    send.mockResolvedValue({ error: null });
    const { sendMail } = await import("./mailer");
    await sendMail(message);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      ...message,
      from: "Orire <sender@example.test>",
    });
  });

  it("reports Resend errors instead of claiming delivery or switching to SMTP", async () => {
    vi.stubEnv("RESEND_API_KEY", "synthetic-key");
    send.mockResolvedValue({ error: { message: "provider refused" } });
    const { sendMail } = await import("./mailer");
    await expect(sendMail(message)).rejects.toThrow("Email send failed (Resend): provider refused");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("delivers a single synthetic message through the isolated SMTP transport", async () => {
    // In-process, loopback-only SMTP sink. No external service or real email.
    const sockets = new Set<Socket>();
    const recipients: string[] = [];
    const delivered: string[] = [];
    const server = createServer(socket => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.setEncoding("utf8");
      socket.write("220 localhost synthetic test\r\n");
      let pending = "";
      let data: string[] | null = null;
      socket.on("data", chunk => {
        pending += chunk;
        let newline: number;
        while ((newline = pending.indexOf("\r\n")) !== -1) {
          const line = pending.slice(0, newline);
          pending = pending.slice(newline + 2);
          if (data) {
            if (line === ".") {
              delivered.push(data.join("\r\n"));
              data = null;
              socket.write("250 message accepted\r\n");
            } else data.push(line);
          } else if (/^(EHLO|HELO) /i.test(line)) {
            socket.write("250 localhost\r\n");
          } else if (/^MAIL FROM:/i.test(line)) {
            socket.write("250 sender accepted\r\n");
          } else if (/^RCPT TO:/i.test(line)) {
            recipients.push(line);
            socket.write("250 recipient accepted\r\n");
          } else if (line === "DATA") {
            data = [];
            socket.write("354 end with dot\r\n");
          } else if (line === "QUIT") {
            socket.end("221 goodbye\r\n");
          } else {
            socket.write("500 unexpected command\r\n");
          }
        }
      });
    });

    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing SMTP test port");
      vi.stubEnv("RESEND_API_KEY", "");
      vi.stubEnv("EMAIL_FROM", "Orire <sender@example.test>");
      vi.stubEnv("MAIL_SMTP_HOST", "127.0.0.1");
      vi.stubEnv("MAIL_SMTP_PORT", String(address.port));
      vi.stubEnv("MAIL_SMTP_USER", "");
      vi.stubEnv("MAIL_SMTP_PASS", "");
      const { sendMail } = await import("./mailer");
      await sendMail(message);
      expect(recipients).toEqual(["RCPT TO:<candidate@example.test>"]);
      expect(delivered).toHaveLength(1);
      expect(delivered[0]).toContain("Subject: Synthetic Orire message");
      expect(delivered[0]).toContain("Reply-To: support@example.test");
      expect(delivered[0]).toContain("Example message");
      expect(send).not.toHaveBeenCalled();
    } finally {
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
