/**
 * Kullanıcı kendi profil / şifre güncellemesi — auth context userId.
 */

import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import { prisma } from "../../prisma/index.js";
import { normalizeTrPhone, PhoneNormalizeError } from "../trial/phoneNormalize.js";
import { AnalyticsEventType } from "../analytics/eventTypes.js";
import { trackEventAsync } from "../analytics/trackEvent.js";

export class AccountServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "AccountServiceError";
  }
}

export type AccountProfileDto = {
  id: string;
  email: string;
  name: string | null;
  phoneNormalized: string | null;
  status: string;
  role: string;
};

export async function getAccountProfile(userId: string): Promise<AccountProfileDto> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      phoneNormalized: true,
      status: true,
      role: true,
    },
  });
  if (!user) {
    throw new AccountServiceError("Kullanıcı bulunamadı.", 404, "USER_NOT_FOUND");
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phoneNormalized: user.phoneNormalized,
    status: user.status,
    role: user.role,
  };
}

export async function updateAccountProfile(
  userId: string,
  input: { name?: string | null; phone?: string | null }
): Promise<AccountProfileDto> {
  const data: { name?: string | null; phoneNormalized?: string | null } = {};

  if (input.name !== undefined) {
    if (input.name === null || (typeof input.name === "string" && !input.name.trim())) {
      data.name = null;
    } else if (typeof input.name === "string") {
      const trimmed = input.name.trim();
      if (trimmed.length > 120) {
        throw new AccountServiceError("Ad soyad en fazla 120 karakter olabilir.", 400, "INVALID_NAME");
      }
      data.name = trimmed;
    } else {
      throw new AccountServiceError("Geçersiz ad soyad.", 400, "INVALID_NAME");
    }
  }

  if (input.phone !== undefined) {
    if (input.phone === null || (typeof input.phone === "string" && !input.phone.trim())) {
      data.phoneNormalized = null;
    } else if (typeof input.phone === "string") {
      try {
        data.phoneNormalized = normalizeTrPhone(input.phone);
      } catch (e) {
        if (e instanceof PhoneNormalizeError) {
          throw new AccountServiceError(e.message, 400, "INVALID_PHONE");
        }
        throw e;
      }
    } else {
      throw new AccountServiceError("Geçersiz telefon.", 400, "INVALID_PHONE");
    }
  }

  if (Object.keys(data).length === 0) {
    throw new AccountServiceError("Güncellenecek alan yok.", 400, "NO_FIELDS");
  }

  try {
    await prisma.user.update({
      where: { id: userId },
      data,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new AccountServiceError(
        "Bu telefon numarası başka bir hesapta kayıtlı.",
        409,
        "PHONE_IN_USE"
      );
    }
    throw e;
  }

  trackEventAsync({
    type: AnalyticsEventType.PROFILE_UPDATED,
    userId,
    props: {},
  });

  return getAccountProfile(userId);
}

export async function changeAccountPassword(
  userId: string,
  input: { currentPassword: string; newPassword: string }
): Promise<void> {
  const current =
    typeof input.currentPassword === "string" ? input.currentPassword : "";
  const next = typeof input.newPassword === "string" ? input.newPassword : "";

  if (!current) {
    throw new AccountServiceError("Mevcut şifre zorunludur.", 400, "CURRENT_REQUIRED");
  }
  if (!next || next.length < 8) {
    throw new AccountServiceError("Yeni şifre en az 8 karakter olmalı.", 400, "INVALID_PASSWORD");
  }
  if (next === current) {
    throw new AccountServiceError(
      "Yeni şifre mevcut şifreyle aynı olamaz.",
      400,
      "PASSWORD_SAME"
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user) {
    throw new AccountServiceError("Kullanıcı bulunamadı.", 404, "USER_NOT_FOUND");
  }

  const ok = await bcrypt.compare(current, user.passwordHash);
  if (!ok) {
    throw new AccountServiceError("Mevcut şifre hatalı.", 400, "CURRENT_INVALID");
  }

  const passwordHash = await bcrypt.hash(next, 10);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  trackEventAsync({
    type: AnalyticsEventType.PASSWORD_CHANGED,
    userId,
    props: {},
  });
}
