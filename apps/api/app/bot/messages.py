from typing import Any

BOT_MESSAGES: dict[str, dict[str, str]] = {
    "uz": {
        "welcome": (
            "Assalomu alaykum! <b>ASR Choyxonasi</b> botiga xush kelibsiz.\n"
            "Tilni tanlang, Mini-App orqali xona band qiling yoki telefon raqamingizni ulashing."
        ),
        "language_saved": "Til o'zbek tiliga o'zgartirildi.",
        "open_tma": "ASR Choyxonasini ochish",
        "share_phone_btn": "Telefon raqamni ulashish",
        "ask_phone_for_otp": "Tasdiqlash kodini olish uchun telefon raqamingizni ulashing:",
        "otp_link_expired": "Tasdiqlash havolasi muddati tugagan. Iltimos, saytdan qayta so'rang.",
        "otp_uz_only": "Faqat +998 bilan boshlanuvchi O'zbekiston raqami qabul qilinadi.",
        "otp_phone_mismatch": "Ulashilgan raqam saytda kiritilgan raqamga mos kelmadi.",
        "otp_code_sent": "ASR Choyxonasi tasdiqlash kodingiz: {code}\nKod 5 daqiqa amal qiladi.",
        "phone_linked": "Telefon raqamingiz ({phone}) tasdiqlandi va hisobingizga biriktirildi.",
        "booking_received": (
            "#{booking_id} bron so'rovingiz qabul qilindi ({space_name}, {guests_count} kishi). "
            "Menejer tasdiqlashini kuting."
        ),
        "booking_confirmed": (
            "#{booking_id} broningiz tasdiqlandi! ({space_name}, {guests_count} kishi). "
            "Sizni kutib qolamiz."
        ),
        "booking_rejected": "Afsuski, #{booking_id} broningiz rad etildi.{reason_part}",
        "reminder_2h": (
            "Eslatma: ASR Choyxonasidagi #{booking_id} broningizga 2 soat qoldi. "
            "Kelishingizni tasdiqlang:"
        ),
        "btn_arriving": "Keldim",
        "btn_cancel": "Bekor qilish",
        "checkin_confirmed": "Kelishingiz tasdiqlandi! Kutib qolamiz.",
        "booking_cancelled": "Broningiz bekor qilindi.",
        "booking_not_found": "Bron topilmadi.",
        "review_prompt": (
            "Tashrifingiz uchun rahmat! #{booking_id} tashrifingizni 1 dan 5 gacha baholang:"
        ),
        "review_thanks": "Bahoyingiz ({rating}/5) uchun rahmat! Yana kutib qolamiz.",
        "staff_new_booking": (
            "Yangi bron #{booking_id}\n"
            "Joy: {space_name}\n"
            "Mehmon: {guest_name} ({guest_phone})\n"
            "Mehmonlar: {guests_count} kishi\n"
            "Vaqt: {start_local}"
        ),
        "staff_pending_reminder": (
            "Eslatma: #{booking_id} bron ({guest_name}, {guests_count} kishi) hali tasdiqlanmagan."
        ),
        "staff_new_event": (
            "Yangi tadbir so'rovi #{event_id}\n"
            "Tur: {event_type}\n"
            "Sana: {event_date}\n"
            "Mehmonlar: {guests_count} kishi\n"
            "Aloqa: {name} ({phone})"
        ),
        "staff_waiter_call": (
            "Chaqiruv ({call_type_label})\n"
            "Joy: {space_name}\n"
            "Sessiya: #{session_id}"
        ),
        "call_waiter": "Ofitsiant chaqirish",
        "call_bill": "Hisobni so'rash",
        "kitchen_new_order": (
            "Yangi buyurtma #{order_id} ({order_type})\n"
            "Joy: {space_name}\n"
            "Taomlar:\n{items_text}"
        ),
    },
    "ru": {
        "welcome": (
            "Здравствуйте! Добро пожаловать в бот <b>ASR Choyxonasi</b>.\n"
            "Выберите язык, откройте Mini-App для бронирования или поделитесь номером телефона."
        ),
        "language_saved": "Язык изменён на русский.",
        "open_tma": "Открыть ASR Choyxonasi",
        "share_phone_btn": "Поделиться номером телефона",
        "ask_phone_for_otp": "Чтобы получить код подтверждения, отправьте свой номер телефона:",
        "otp_link_expired": (
            "Срок действия ссылки истёк. Пожалуйста, запросите код на сайте заново."
        ),
        "otp_uz_only": "Принимаются только номера Узбекистана (+998).",
        "otp_phone_mismatch": "Отправленный номер не совпадает с номером на сайте.",
        "otp_code_sent": "Ваш код подтверждения ASR Choyxonasi: {code}\nКод действует 5 минут.",
        "phone_linked": "Ваш номер ({phone}) подтверждён и привязан к аккаунту.",
        "booking_received": (
            "Заявка на бронь #{booking_id} принята ({space_name}, {guests_count} гост.). "
            "Ожидайте подтверждения менеджера."
        ),
        "booking_confirmed": (
            "Бронь #{booking_id} подтверждена! ({space_name}, {guests_count} гост.). "
            "Ждём вас!"
        ),
        "booking_rejected": "К сожалению, бронь #{booking_id} отклонена.{reason_part}",
        "reminder_2h": (
            "Напоминание: до вашей брони #{booking_id} в ASR Choyxonasi осталось 2 часа. "
            "Подтвердите визит:"
        ),
        "btn_arriving": "Приду",
        "btn_cancel": "Отменить",
        "checkin_confirmed": "Ваш визит подтверждён! Ждём вас.",
        "booking_cancelled": "Ваша бронь отменена.",
        "booking_not_found": "Бронь не найдена.",
        "review_prompt": (
            "Спасибо за визит! Оцените ваше посещение #{booking_id} от 1 до 5:"
        ),
        "review_thanks": "Спасибо за вашу оценку ({rating}/5)! Будем рады видеть вас снова.",
        "staff_new_booking": (
            "Новая бронь #{booking_id}\n"
            "Зал/комната: {space_name}\n"
            "Гость: {guest_name} ({guest_phone})\n"
            "Гостей: {guests_count}\n"
            "Время: {start_local}"
        ),
        "staff_pending_reminder": (
            "Напоминание: бронь #{booking_id} ({guest_name}, {guests_count} гост.) "
            "всё ещё ждёт подтверждения."
        ),
        "staff_new_event": (
            "Новая заявка на банкет #{event_id}\n"
            "Тип: {event_type}\n"
            "Дата: {event_date}\n"
            "Гостей: {guests_count}\n"
            "Контакт: {name} ({phone})"
        ),
        "staff_waiter_call": (
            "Вызов ({call_type_label})\n"
            "Место: {space_name}\n"
            "Сессия: #{session_id}"
        ),
        "call_waiter": "Вызов официанта",
        "call_bill": "Запрос счёта",
        "kitchen_new_order": (
            "Новый заказ #{order_id} ({order_type})\n"
            "Место: {space_name}\n"
            "Блюда:\n{items_text}"
        ),
    },
    "en": {
        "welcome": (
            "Welcome to <b>ASR Choyxonasi</b>!\n"
            "Choose your language, open the Mini-App to reserve, or share your phone number."
        ),
        "language_saved": "Language switched to English.",
        "open_tma": "Open ASR Choyxonasi",
        "share_phone_btn": "Share phone number",
        "ask_phone_for_otp": "Share your phone number to receive the verification code:",
        "otp_link_expired": "Verification link expired. Please request a new code on the website.",
        "otp_uz_only": "Only Uzbekistan (+998) phone numbers are accepted.",
        "otp_phone_mismatch": "Shared phone number does not match the website request.",
        "otp_code_sent": "Your ASR Choyxonasi verification code: {code}\nValid for 5 minutes.",
        "phone_linked": "Your phone ({phone}) has been verified and linked to your account.",
        "booking_received": (
            "Reservation request #{booking_id} received ({space_name}, {guests_count} guests). "
            "Waiting for manager confirmation."
        ),
        "booking_confirmed": (
            "Reservation #{booking_id} confirmed! ({space_name}, {guests_count} guests)."
        ),
        "booking_rejected": "Unfortunately, reservation #{booking_id} was declined.{reason_part}",
        "reminder_2h": (
            "Reminder: 2 hours left until reservation #{booking_id} at ASR Choyxonasi. "
            "Please confirm your arrival:"
        ),
        "btn_arriving": "I'm coming",
        "btn_cancel": "Cancel",
        "checkin_confirmed": "Arrival confirmed! See you soon.",
        "booking_cancelled": "Your reservation has been cancelled.",
        "booking_not_found": "Reservation not found.",
        "review_prompt": (
            "Thank you for visiting! Please rate your visit #{booking_id} from 1 to 5:"
        ),
        "review_thanks": "Thank you for rating us {rating}/5!",
    },
}


def render_bot_message(key: str, lang: str = "uz", **kwargs: Any) -> str:
    """Render localized bot message with automatic fallback to Uzbek ('uz')."""
    normalized = (lang or "uz").lower()[:2]
    lang_dict = BOT_MESSAGES.get(normalized) or BOT_MESSAGES["uz"]
    template = lang_dict.get(key) or BOT_MESSAGES["uz"][key]
    return template.format(**kwargs) if kwargs else template
