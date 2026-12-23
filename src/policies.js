// The policy pages. The admin can change each text, in English and Arabic. The first texts describe how this website works.
const { db } = require('./db');

const POLICIES = {
  delivery: {
    title: 'Delivery',
    en: `We deliver food to the address you give at checkout. We don't offer pickup.
The delivery fee, the smallest order and the usual delivery time are shown before you order. The time is an estimate and can be longer when we are busy or the weather is bad.
Please keep your phone on. If the driver can't find you or reach you, we may have to cancel the order.
You can pay the driver in cash when the food arrives. If checkout offers card or mobile wallet, you can also pay when you order.`,
    ar: `نوصل الطعام إلى العنوان الذي تكتبه عند إتمام الطلب. لا يوجد استلام من المطعم.
تظهر رسوم التوصيل وأقل قيمة للطلب ووقت التوصيل المعتاد قبل أن تطلب. الوقت تقريبي، وقد يطول عند الازدحام أو سوء الطقس.
يرجى إبقاء هاتفك مفتوحًا. إذا لم يتمكن السائق من إيجادك أو الاتصال بك، فقد نضطر إلى إلغاء الطلب.
يمكنك الدفع للسائق نقدًا عند وصول الطعام. وإذا ظهر خيار البطاقة أو المحفظة عند إتمام الطلب، فيمكنك أيضًا الدفع عند الطلب.`,
  },
  cancellation: {
    title: 'Cancellation and problems with an order',
    en: `You can cancel an order on its page until we start preparing it. You pay nothing.
If you paid online, we send all your money back when an order is cancelled. Your bank can take several days to show it.
After we start preparing it, you can't cancel on the website. Please contact us.
If we have to cancel your order, we tell you the reason and you pay nothing.
If something is missing, wrong or not good, contact us on the same day with your order number. We will check it and agree with you on a new dish or your money back.`,
    ar: `يمكنك إلغاء الطلب من صفحته إلى أن نبدأ بتحضيره، ولا تدفع شيئًا.
إذا دفعت عبر الإنترنت فسنعيد إليك المبلغ كاملًا عند إلغاء الطلب. قد يحتاج البنك إلى عدة أيام ليظهر المبلغ.
بعد أن نبدأ بالتحضير لا يمكنك الإلغاء من الموقع. يرجى التواصل معنا.
إذا اضطررنا إلى إلغاء طلبك فسنخبرك بالسبب، ولا تدفع شيئًا.
إذا كان هناك صنف ناقص أو خاطئ أو غير جيد، فتواصل معنا في اليوم نفسه مع ذكر رقم الطلب. سنتحقق من الأمر ونتفق معك على طبق جديد أو إعادة المبلغ.`,
  },
  privacy: {
    title: 'Privacy',
    en: `We keep your name, email, phone, delivery addresses, orders and reviews. We need them to deliver your food, answer your questions and keep our records.
Our staff and the driver see your name, phone and address. We don't sell your details.
Your password is stored in a protected form that nobody can read. If you pay online, you do it on the page of our payment company, PayTabs. We send it your name, email, phone, address and the amount, and we never see your card number.
Reviews are public and show only your first name.
The website uses cookies only to keep your cart, your login and your language.
To see, correct or delete your details, contact us.`,
    ar: `نحتفظ باسمك وبريدك الإلكتروني وهاتفك وعناوين التوصيل وطلباتك وتقييماتك. نحتاج إليها لتوصيل طعامك والإجابة عن أسئلتك وحفظ سجلاتنا.
يرى موظفونا والسائق اسمك وهاتفك وعنوانك. نحن لا نبيع بياناتك.
تُحفظ كلمة المرور بشكل محمي لا يستطيع أحد قراءته. إذا دفعت عبر الإنترنت فستدفع في صفحة شركة الدفع PayTabs. نرسل إليها اسمك وبريدك وهاتفك وعنوانك والمبلغ، ولا نرى رقم بطاقتك أبدًا.
التقييمات علنية ولا يظهر فيها إلا اسمك الأول.
يستخدم الموقع ملفات تعريف الارتباط فقط لحفظ سلتك وتسجيل دخولك ولغتك.
للاطلاع على بياناتك أو تصحيحها أو حذفها، تواصل معنا.`,
  },
  terms: {
    title: 'Terms',
    en: `You need an account to order. Please give a correct name, phone and address.
The price you pay is the total shown when you place the order. Later price changes don't affect it.
We may refuse or cancel an order, for example when a dish runs out or the address is too far. We tell you the reason.
We list the allergens we know for each dish, but our kitchen uses many ingredients. If you have an allergy, contact us before you order.
A discount code can be used once in an order and can't be exchanged for cash.`,
    ar: `تحتاج إلى حساب كي تطلب. يرجى كتابة اسم وهاتف وعنوان صحيحين.
السعر الذي تدفعه هو المجموع الظاهر عند إرسال الطلب، ولا تؤثر فيه تغييرات الأسعار لاحقًا.
قد نرفض طلبًا أو نلغيه، مثلًا عند نفاد طبق أو إذا كان العنوان بعيدًا جدًا، وسنخبرك بالسبب.
نذكر مسببات الحساسية التي نعرفها في كل طبق، لكن مطبخنا يستخدم مكونات كثيرة. إذا كانت لديك حساسية فتواصل معنا قبل أن تطلب.
يُستخدم رمز خصم واحد في الطلب، ولا يمكن استبداله بالنقود.`,
  },
};
const saved = () => JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'policies'").get()?.value || '{}');
const policy = (name) => ({ ...POLICIES[name], ...saved()[name] });
const savePolicy = (name, texts) => db.prepare("INSERT INTO settings (key, value) VALUES ('policies', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...saved(), [name]: texts }));

module.exports = { POLICIES, policy, savePolicy };
