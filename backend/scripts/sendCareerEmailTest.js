const {
  isValidEmail,
  sendCareerEmail,
} = require("../utils/careerEmail");

const args = process.argv.slice(2);
const recipientIndex = args.indexOf("--to");
const recipient = recipientIndex >= 0 ? args[recipientIndex + 1] : "";

const main = async () => {
  if (!args.includes("--confirm-authorized-recipient") || !isValidEmail(recipient)) {
    console.error(
      "Usage: npm run email:test -- --to <authorized-address> --confirm-authorized-recipient"
    );
    process.exitCode = 2;
    return;
  }

  try {
    const result = await sendCareerEmail({
      application: {
        fullName: "Recruitment email test",
        email: recipient,
        position: "Email delivery configuration",
      },
      type: "delivery_test",
    });
    console.log(
      JSON.stringify(
        {
          status: "provider_accepted",
          provider: result.provider,
          providerMessageId: result.messageId,
          recipientDeliveryStatus: "unknown",
          message:
            "The provider accepted the test message. Recipient inbox delivery is not confirmed.",
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error(
      JSON.stringify(
        {
          status: "failed",
          code: error.code || "EMAIL_PROVIDER_FAILED",
          message: error.message || "The provider did not accept the test message.",
        },
        null,
        2
      )
    );
    process.exitCode = 1;
  }
};

main();
