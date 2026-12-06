const {
  verifyCareerEmailConfiguration,
} = require("../utils/careerEmail");

const main = async () => {
  try {
    const result = await verifyCareerEmailConfiguration();
    console.log(JSON.stringify({ ok: true, ...result }, null, 2));
  } catch (error) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          code: error.code || "EMAIL_PROVIDER_VERIFY_FAILED",
          message: error.message || "Email provider verification failed.",
        },
        null,
        2
      )
    );
    process.exitCode = 1;
  }
};

main();
