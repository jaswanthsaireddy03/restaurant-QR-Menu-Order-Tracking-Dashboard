"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Flame, Mail, Lock, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { apiFetch, setAdminToken } from "@/lib/api";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await apiFetch("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        setError(data.error || "Invalid email or password");
        setLoading(false);
        return;
      }
      setAdminToken(data.token);
      router.push("/admin");
    } catch {
      setError("Could not reach backend server");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#1f1a17] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-[#e8402c]/15 border border-[#e8402c]/20 mb-4">
            <Flame className="w-9 h-9 text-[#e8402c]" />
          </div>
          <h1
            className="text-2xl font-extrabold tracking-tight text-[#fbf3e7]"
            style={{ fontFamily: "var(--font-fraunces), serif" }}
          >
            Admin Login
          </h1>
          <p className="text-sm text-[#a89b8c] mt-1.5">
            Dine Devine — Dashboard
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <Mail className="w-4 h-4 text-[#f4b41a]" />
              <Label
                htmlFor="email"
                className="font-semibold text-sm text-[#fbf3e7]"
              >
                Email
              </Label>
            </div>
            <Input
              id="email"
              type="email"
              placeholder="admin@chillilounge.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-11 bg-[#2a2420] border-[#3d3530] focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20 rounded-xl text-sm text-[#fbf3e7] placeholder:text-[#a89b8c]/60"
              autoComplete="email"
            />
          </div>

          <div>
            <div className="flex items-center gap-2.5 mb-2.5">
              <Lock className="w-4 h-4 text-[#f4b41a]" />
              <Label
                htmlFor="password"
                className="font-semibold text-sm text-[#fbf3e7]"
              >
                Password
              </Label>
            </div>
            <Input
              id="password"
              type="password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="h-11 bg-[#2a2420] border-[#3d3530] focus-visible:border-[#f4b41a] focus-visible:ring-[#f4b41a]/20 rounded-xl text-sm text-[#fbf3e7] placeholder:text-[#a89b8c]/60"
              autoComplete="current-password"
            />
          </div>

          {error && (
            <p className="text-sm text-[#e8402c] bg-[#e8402c]/10 rounded-xl px-4 py-2.5 text-center">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-12 bg-[#e8402c] hover:bg-[#d63825] text-white rounded-xl font-bold text-sm active:scale-[0.97] transition-all shadow-lg shadow-[#e8402c]/25 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : null}
            Sign In
          </Button>
        </form>

        <p className="text-center text-[0.7rem] text-[#a89b8c]/40 mt-8">
          Dine Devine &bull; Admin Panel
        </p>
      </div>
    </div>
  );
}
