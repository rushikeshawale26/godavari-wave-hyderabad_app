const branchPhones = require("../config/branchPhones");

const mongoose = require("mongoose");
const Branch = require("../models/Branch");

const branches = [
  {
    city: "Rajahmundry",
    isHeadquarters: true,
    address:
      "3rd Floor,BVR Enclave , Above Yamaha Showroom,Morampudi, Rajamahendravaram,AP 533103.",
    phones: ["+91 " + branchPhones.Rajahmundry],
    imageUrl:
      "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1200&q=85",
    lat: 17.0005,
    lng: 81.804,
    region: "Rajamahendravaram, Andhra Pradesh",
    openTime: "09:00",
    closeTime: "18:00",
    mapPosition: { x: 52, y: 73 },
    order: 1,
  },
  {
    city: "Hyderabad",
    isHeadquarters: false,
    address: "Meenakshi Tech Park, Gachibowli, Hyderabad, Telangana",
    phones: ["+91 " + branchPhones.Hyderabad],
    imageUrl:
      "https://images.unsplash.com/photo-1570168007204-dfb528c6958f?auto=format&fit=crop&w=1200&q=85",
    lat: 17.385,
    lng: 78.4867,
    region: "Gachibowli, Hyderabad, Telangana",
    openTime: "09:00",
    closeTime: "18:00",
    mapPosition: { x: 44, y: 64 },
    order: 2,
  },
  {
    city: "Visakhapatnam",
    isHeadquarters: false,
    address:
      "KP ICON,opp.MK Gold Coast,Yendada,Visakhapatnam,Andhra Pradesh",
    phones: ["+91 " + branchPhones.Visakhapatnam],
    imageUrl:
      "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=1200&q=85",
    lat: 17.6868,
    lng: 83.2185,
    region: "Yendada, Visakhapatnam, Andhra Pradesh",
    openTime: "09:00",
    closeTime: "18:00",
    mapPosition: { x: 58, y: 68 },
    order: 3,
  },
  {
    city: "Vijayawada",
    isHeadquarters: false,
    address: "Vijayawada, Andhra Pradesh",
    phones: ["+91 " + branchPhones.Vijayawada],
    imageUrl:
      "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=85",
    lat: 16.5062,
    lng: 80.648,
    region: "Vijayawada, Andhra Pradesh",
    openTime: "09:00",
    closeTime: "18:00",
    mapPosition: { x: 50, y: 70 },
    order: 4,
  },
];

// Use the native collection for existing rows so even timestamps stay intact.
async function seedBranches({ insertMissing = false } = {}) {
  const collation = { locale: "en", strength: 2 };
  for (const branch of branches) {
    const { city, phones } = branch;
    const result = await Branch.collection.updateOne(
      { city }, { $set: { phones } }, { collation }
    );
    if (insertMissing && !result.matchedCount) {
      await Branch.updateOne(
        { city }, { $setOnInsert: branch },
        { upsert: true, collation, timestamps: false }
      );
    }
    if (!result.matchedCount && !insertMissing) console.warn("Missing branch:", city);
    else console.log("Branch phone checked:", city);
  }
}

module.exports = { seedBranches };

if (require.main === module) {
  require("dotenv").config();
  async function run() {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
    await mongoose.connect(process.env.MONGO_URI);
    const insertMissing = !process.argv.includes("--phones-only");
    if (insertMissing) await Branch.init();
    await seedBranches({ insertMissing });
  }
  run().catch((error) => {
    console.error("Branch seed failed:", error.message);
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}
