import type { AbstractIntlMessages } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing, type AppLocale } from "./routing";

function mergeWithUzFallback(
  fallback: AbstractIntlMessages,
  override: AbstractIntlMessages,
): AbstractIntlMessages {
  const result: AbstractIntlMessages = { ...fallback };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = fallback[key];
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      baseValue &&
      typeof baseValue === "object" &&
      !Array.isArray(baseValue)
    ) {
      result[key] = mergeWithUzFallback(
        baseValue as AbstractIntlMessages,
        value as AbstractIntlMessages,
      );
    } else if (typeof value === "string" && value !== "") {
      result[key] = value;
    }
  }
  return result;
}

export default getRequestConfig(async ({ requestLocale }) => {
  let locale = await requestLocale;
  if (!locale || !routing.locales.includes(locale as AppLocale)) {
    locale = routing.defaultLocale;
  }

  const uzMessages = (await import("../../messages/uz.json"))
    .default as AbstractIntlMessages;
  const targetMessages =
    locale === "uz"
      ? uzMessages
      : ((await import(`../../messages/${locale}.json`))
          .default as AbstractIntlMessages);

  const mergedMessages =
    locale === "uz" ? uzMessages : mergeWithUzFallback(uzMessages, targetMessages);

  return {
    locale,
    messages: mergedMessages,
    getMessageFallback({ namespace, key }) {
      const path = namespace ? `${namespace}.${key}` : key;
      let cursor: unknown = uzMessages;
      for (const segment of path.split(".")) {
        if (cursor && typeof cursor === "object" && segment in cursor) {
          cursor = (cursor as Record<string, unknown>)[segment];
        } else {
          return "";
        }
      }
      return typeof cursor === "string" ? cursor : "";
    },
  };
});
