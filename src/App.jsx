import { useEffect, useMemo, useState, useRef } from "react";
import { Routes, Route, useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import "./App.css";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import ReactGA from "react-ga4";
import Quotations from "./Quotations";
import CustomerShopping from "./CustomerShopping.jsx";
import { recoveryKey, readRecovery, beginRecovery, recordRecovery, finishRecovery, basketIdentity, recoveryRequest, paymentGuidance, withCheckoutLock, assertRecoverySnapshot } from "./customer-recovery-client.mjs";
import { paymentAttemptRequest, attemptMessage } from "./customer-payment-attempt.mjs";
import { persistedPaymentMethod, paymentReturnNotice } from "./customer-payment-integrity.mjs";
import { BASKET_KEY, saveBasket, recoverCart, reconcileCart, deliveryQuote } from "./customer-checkout-model.mjs";


const NOVEMBER_CAMPAIGN_ACTIVE = false;

const WHATSAPP_NUMBER = "27687597884";
const EFT_BANK = "Capitec";
const EFT_ACCOUNT_NAME = "The Snack Merchant";
const EFT_ACCOUNT_NUMBER = "2546259586";
const EFT_BRANCH_CODE = "470010";
const EFT_SWIFT = "N/A";
const EFT_REFERENCE = "Customer Name + Cell";
const DELIVERY_TIERS = [
  { maxKg: 5, fee: 69 },
  { maxKg: 10, fee: 119 },
  { maxKg: 15, fee: 179 },
  { maxKg: 20, fee: 249 },
];

const DELIVERY_METHOD = "PUDO Delivery";
// Explicit isolated CP integration build uses only the local fixture server.
const ISOLATED_INTEGRATION = import.meta.env.MODE === "ux-integration";
// Keep production recovery disabled until the backend/migration and gateway are verified.
const RECOVERY_ENABLED = ISOLATED_INTEGRATION;
if (ISOLATED_INTEGRATION && !["localhost", "127.0.0.1"].includes(window.location.hostname)) {
  throw new Error("The isolated integration build must only run on loopback.");
}
const API_BASE_URL = ISOLATED_INTEGRATION ? window.location.origin :
  ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? `http://${window.location.hostname}:5000`
    : "https://snack-merchant-app.onrender.com";
const RESELLER_API_BASE_URL =
  "https://snack-merchant-reseller-app.onrender.com";    

const CUSTOMER_CATEGORIES = [
  "All",
  "Peanuts",
  "Cashews",
  "Almonds",
  "Macadamias",
  "Pistachios",
  "Pecans",
  "Walnuts",
  "Hazelnuts",
  "Brazil Nuts",
  "Mixed Nuts",
  "Dried Fruit",
  "Diced Fruit",
  "Seeds",
  "Honey",
  "Health Pantry",
  "Savoury Snacks",
];
function getCustomerCategory(product) {
  const name = `${product.name || ""} ${product.product_name || ""}`.toLowerCase();

  if (name.includes("peanut")) return "Peanuts";
  if (name.includes("cashew")) return "Cashews";
  if (name.includes("almond")) return "Almonds";
  if (name.includes("macadamia")) return "Macadamias";
  if (name.includes("pistachio")) return "Pistachios";
  if (name.includes("pecan")) return "Pecans";
  if (name.includes("walnut")) return "Walnuts";
  if (name.includes("hazelnut")) return "Hazelnuts";
  if (name.includes("brazil")) return "Brazil Nuts";

  if (
    name.includes("mixed nut") ||
    name.includes("nut mix") ||
    name.includes("nutty remix") ||
    name.includes("trail mix")
  ) return "Mixed Nuts";

  if (
    name.includes("diced") ||
    name.includes("fruit cubes") ||
    name.includes("sugar cubes")
  ) return "Diced Fruit";

  if (
    name.includes("mango") ||
    name.includes("apple") ||
    name.includes("apricot") ||
    name.includes("banana") ||
    name.includes("coconut") ||
    name.includes("cranberr") ||
    name.includes("date") ||
    name.includes("fig") ||
    name.includes("goji") ||
    name.includes("guava") ||
    name.includes("mango") ||
    name.includes("papaya") ||
    name.includes("peach") ||
    name.includes("pineapple") ||
    name.includes("prune") ||
    name.includes("raisin") ||
    name.includes("sultana") ||
    name.includes("fruit")
  ) return "Dried Fruit";

  if (name.includes("seed")) return "Seeds";
  if (name.includes("honey")) return "Honey";

  if (
    name.includes("oats") ||
    name.includes("porridge") ||
    name.includes("talbina") ||
    name.includes("health") ||
    name.includes("breakfast")
  ) return "Health Pantry";

  if (
    name.includes("sev") ||
    name.includes("murku") ||
    name.includes("chevro") ||
    name.includes("ghantia") ||
    name.includes("fried peas") ||
    name.includes("sweet sticks")
  ) return "Savoury Snacks";

  return "Mixed Nuts";
}

const catalog = [
  {
    code: "CNL01",
    name: "Almonds Raw NPS",
    category: "Nuts & Premium Nuts",
    desc: "Natural raw almonds perfect for healthy snacking and baking.",
    variants: [
      { size: "1kg", price: 250 },
      { size: "500g", price: 125 },
      { size: "250g", price: 69 },
      { size: "100g", price: 30 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL02",
    name: "Almond Flakes / Ground / Slivered",
    category: "Nuts & Premium Nuts",
    desc: "Ideal for baking, desserts, cereals and toppings.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL03",
    name: "Almond Sprinkles / Nibs",
    category: "Nuts & Premium Nuts",
    desc: "Crunchy almond pieces perfect for desserts and baking.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL04",
    name: "Almonds Coloured",
    category: "Nuts & Premium Nuts",
    desc: "Candy-coated almonds ideal for gifting and celebrations.",
    variants: [
      { size: "1kg", price: 365 },
      { size: "500g", price: 182 },
      { size: "250g", price: 97 },
      { size: "100g", price: 43 },
      { size: "50g", price: 25 },
    ],
  },
  {
    code: "CNL05",
    name: "Almonds Roasted Salted",
    category: "Nuts & Premium Nuts",
    desc: "Classic roasted salted almonds with rich nutty flavour.",
    variants: [
      { size: "1kg", price: 243 },
      { size: "500g", price: 122 },
      { size: "250g", price: 65 },
      { size: "100g", price: 30 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL06",
    name: "Brazil Nuts Pieces",
    category: "Nuts & Premium Nuts",
    desc: "Premium Brazil nut pieces rich in flavour and nutrients.",
    variants: [
      { size: "1kg", price: 412 },
      { size: "500g", price: 206 },
      { size: "250g", price: 108 },
      { size: "100g", price: 45 },
      { size: "50g", price: 24 },
    ],
  },
  {
    code: "CNL07",
    name: "Cashews Split Scorched",
    category: "Nuts & Premium Nuts",
    desc: "Crunchy roasted cashew pieces perfect for everyday snacking.",
    variants: [
      { size: "1kg", price: 207 },
      { size: "500g", price: 103 },
      { size: "250g", price: 55 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL08",
    name: "Cashews Whole Raw / Salted / Peri-Peri",
    category: "Nuts & Premium Nuts",
    desc: "Premium whole cashews available in classic and flavoured options.",
    variants: [
      { size: "1kg", price: 257 },
      { size: "500g", price: 128 },
      { size: "250g", price: 71 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL09",
    name: "Cashews Zesty Lime & Sea Salt",
    category: "Nuts & Premium Nuts",
    desc: "Tangy lime and sea salt cashews with bold flavour.",
    variants: [
      { size: "1kg", price: 257 },
      { size: "500g", price: 128 },
      { size: "250g", price: 71 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL10",
    name: "Cashews BBQ",
    category: "Nuts & Premium Nuts",
    desc: "Smoky BBQ flavoured cashews perfect for entertaining.",
    variants: [
      { size: "1kg", price: 257 },
      { size: "500g", price: 128 },
      { size: "250g", price: 71 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL11",
    name: "Cashews Cream Cheese & Chives",
    category: "Nuts & Premium Nuts",
    desc: "Creamy savoury cashews with rich herb flavour.",
    variants: [
      { size: "1kg", price: 257 },
      { size: "500g", price: 128 },
      { size: "250g", price: 71 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL12",
    name: "Giant Redskin Peanuts",
    category: "Nuts & Premium Nuts",
    desc: "Traditional roasted redskin peanuts full of flavour.",
    variants: [
      { size: "1kg", price: 88 },
      { size: "500g", price: 44 },
      { size: "250g", price: 27 },
      { size: "100g", price: 14 },
      { size: "50g", price: 8 },
    ],
  },
  {
    code: "CNL13",
    name: "Hazelnuts Natural Skin",
    category: "Nuts & Premium Nuts",
    desc: "Premium hazelnuts ideal for snacking and baking.",
    variants: [
      { size: "1kg", price: 486 },
      { size: "500g", price: 243 },
      { size: "250g", price: 128 },
      { size: "100g", price: 54 },
      { size: "50g", price: 31 },
    ],
  },
  {
    code: "CNL14",
    name: "Hazelnuts Blanched",
    category: "Nuts & Premium Nuts",
    desc: "Smooth blanched hazelnuts perfect for desserts and platters.",
    variants: [
      { size: "1kg", price: 668 },
      { size: "500g", price: 334 },
      { size: "250g", price: 167 },
      { size: "100g", price: 74 },
      { size: "50g", price: 43 },
    ],
  },
  {
    code: "CNL15",
    name: "Health Fanatic",
    category: "Nuts & Premium Nuts",
    desc: "Healthy nut and fruit blend packed with flavour and nutrition.",
    variants: [
      { size: "1kg", price: 216 },
      { size: "500g", price: 108 },
      { size: "250g", price: 59 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL16",
    name: "Nutty Remix",
    category: "Nuts & Premium Nuts",
    desc: "Delicious mixed nut snack blend for everyday enjoyment.",
    variants: [
      { size: "1kg", price: 216 },
      { size: "500g", price: 108 },
      { size: "250g", price: 59 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL17",
    name: "Macadamia & Cranberry Mix",
    category: "Nuts & Premium Nuts",
    desc: "Sweet and crunchy premium macadamia and cranberry blend.",
    variants: [
      { size: "1kg", price: 230 },
      { size: "500g", price: 115 },
      { size: "250g", price: 61 },
      { size: "100g", price: 26 },
      { size: "50g", price: 14 },
    ],
  },
  {
    code: "CNL18",
    name: "Macadamia Halves",
    category: "Nuts & Premium Nuts",
    desc: "Premium buttery macadamia halves for healthy snacking.",
    variants: [
      { size: "1kg", price: 243 },
      { size: "500g", price: 122 },
      { size: "250g", price: 65 },
      { size: "100g", price: 30 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL19",
    name: "Macadamia Pieces",
    category: "Nuts & Premium Nuts",
    desc: "Crunchy macadamia pieces ideal for cereals and baking.",
    variants: [
      { size: "1kg", price: 230 },
      { size: "500g", price: 115 },
      { size: "250g", price: 61 },
      { size: "100g", price: 26 },
      { size: "50g", price: 14 },
    ],
  },
  {
    code: "CNL20",
    name: "Macadamia Pieces Salted",
    category: "Nuts & Premium Nuts",
    desc: "Salted macadamia pieces with rich buttery flavour.",
    variants: [
      { size: "1kg", price: 284 },
      { size: "500g", price: 142 },
      { size: "250g", price: 78 },
      { size: "100g", price: 35 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL21",
    name: "Macadamia Whole Plain",
    category: "Nuts & Premium Nuts",
    desc: "Whole premium macadamias perfect for gifting and platters.",
    variants: [
      { size: "1kg", price: 284 },
      { size: "500g", price: 142 },
      { size: "250g", price: 78 },
      { size: "100g", price: 35 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL22",
    name: "Mixed Nuts Raw",
    category: "Nuts & Premium Nuts",
    desc: "Healthy raw mixed nuts ideal for snacking and meal prep.",
    variants: [
      { size: "1kg", price: 270 },
      { size: "500g", price: 135 },
      { size: "250g", price: 74 },
      { size: "100g", price: 34 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL23",
    name: "Mixed Nuts Roasted Salted",
    category: "Nuts & Premium Nuts",
    desc: "Premium roasted mixed nuts with savoury crunch.",
    variants: [
      { size: "1kg", price: 277 },
      { size: "500g", price: 138 },
      { size: "250g", price: 76 },
      { size: "100g", price: 34 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL24",
    name: "Peanuts Blanched Raw / Salted / Peri-Peri",
    category: "Peanuts & Everyday Snacks",
    desc: "Classic peanuts available raw, salted or spicy peri-peri.",
    variants: [
      { size: "1kg", price: 97 },
      { size: "500g", price: 51 },
      { size: "250g", price: 34 },
      { size: "100g", price: 14 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL25",
    name: "Peanuts BBQ / Tomato Chilli",
    category: "Peanuts & Everyday Snacks",
    desc: "Bold flavoured peanuts with smoky BBQ and chilli seasoning.",
    variants: [
      { size: "1kg", price: 97 },
      { size: "500g", price: 51 },
      { size: "250g", price: 34 },
      { size: "100g", price: 14 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL26",
    name: "Peanuts Redskin Salted / Peri-Peri",
    category: "Peanuts & Everyday Snacks",
    desc: "Traditional redskin peanuts with savoury or spicy flavour.",
    variants: [
      { size: "1kg", price: 81 },
      { size: "500g", price: 44 },
      { size: "250g", price: 24 },
      { size: "100g", price: 12 },
      { size: "50g", price: 8 },
    ],
  },
  {
    code: "CNL27",
    name: "Peanuts & Raisins Mix",
    category: "Peanuts & Everyday Snacks",
    desc: "Sweet and savoury peanut and raisin combination.",
    variants: [
      { size: "1kg", price: 97 },
      { size: "500g", price: 51 },
      { size: "250g", price: 34 },
      { size: "100g", price: 14 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL28",
    name: "Pecan Halves",
    category: "Nuts & Premium Nuts",
    desc: "Rich buttery pecans perfect for baking and snacking.",
    variants: [
      { size: "1kg", price: 243 },
      { size: "500g", price: 122 },
      { size: "250g", price: 65 },
      { size: "100g", price: 30 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL29",
    name: "Pecan Pieces A-Grade",
    category: "Nuts & Premium Nuts",
    desc: "Crunchy pecan pieces ideal for desserts and cereals.",
    variants: [
      { size: "1kg", price: 230 },
      { size: "500g", price: 115 },
      { size: "250g", price: 61 },
      { size: "100g", price: 26 },
      { size: "50g", price: 14 },
    ],
  },
  {
    code: "CNL30",
    name: "Pistachio Cleaned Kernels",
    category: "Nuts & Premium Nuts",
    desc: "Premium pistachio kernels with rich nutty flavour.",
    variants: [
      { size: "1kg", price: 668 },
      { size: "500g", price: 334 },
      { size: "250g", price: 167 },
      { size: "100g", price: 74 },
      { size: "50g", price: 43 },
    ],
  },
  {
    code: "CNL31",
    name: "Pistachio in Shell",
    category: "Nuts & Premium Nuts",
    desc: "Classic pistachios in shell for premium snacking.",
    variants: [
  { size: "1kg", price: 380 },
  { size: "500g", price: 190 },
  { size: "250g", price: 101 },
  { size: "100g", price: 43 },
  { size: "50g", price: 24 },
],
  },
  {
    code: "CNL32",
    name: "Pistachio Slivered",
    category: "Nuts & Premium Nuts",
    desc: "Slivered pistachios perfect for gourmet baking and platters.",
    variants: [
      { size: "1kg", price: 1283 },
      { size: "500g", price: 675 },
      { size: "250g", price: 385 },
      { size: "100g", price: 135 },
      { size: "50g", price: 74 },
    ],
  },
  {
    code: "CNL33",
    name: "Walnuts",
    category: "Nuts & Premium Nuts",
    desc: "Nutritious walnuts ideal for healthy lifestyles and baking.",
    variants: [
      { size: "1kg", price: 270 },
      { size: "500g", price: 135 },
      { size: "250g", price: 74 },
      { size: "100g", price: 34 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL34",
    name: "Caramelized Almonds",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Crunchy caramel-coated almonds with sweet golden flavour.",
    variants: [
      { size: "1kg", price: 297 },
      { size: "500g", price: 149 },
      { size: "250g", price: 77 },
      { size: "100g", price: 32 },
      { size: "50g", price: 22 },
    ],
  },
  {
    code: "CNL35",
    name: "Caramelized Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Premium cashews coated in delicious caramel glaze.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL36",
    name: "Caramelized Sesame Seed Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Sweet caramelized cashews finished with sesame crunch.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL37",
    name: "Caramelized Giant Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Large crunchy peanuts coated in sweet caramel.",
    variants: [
      { size: "1kg", price: 108 },
      { size: "500g", price: 54 },
      { size: "250g", price: 34 },
      { size: "100g", price: 16 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL38",
    name: "Caramelized Macadamia",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Luxury caramelized macadamias with buttery sweetness.",
    variants: [
      { size: "1kg", price: 331 },
      { size: "500g", price: 165 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL39",
    name: "Caramelized Mixed Nuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Mixed nut blend coated in rich caramel flavour.",
    variants: [
      { size: "1kg", price: 243 },
      { size: "500g", price: 122 },
      { size: "250g", price: 65 },
      { size: "100g", price: 30 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL40",
    name: "Caramelized Pecans",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Premium pecans coated in crunchy caramel glaze.",
    variants: [
      { size: "1kg", price: 344 },
      { size: "500g", price: 172 },
      { size: "250g", price: 88 },
      { size: "100g", price: 38 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL41",
    name: "Caramelized Small Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Sweet caramelized peanuts ideal for snacking and sharing.",
    variants: [
      { size: "1kg", price: 108 },
      { size: "500g", price: 54 },
      { size: "250g", price: 34 },
      { size: "100g", price: 16 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL42",
    name: "Salted Caramelized Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Sweet and salty caramelized cashews with rich flavour.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL43",
    name: "Salted Caramelized Macadamia",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Premium salted caramel macadamias with buttery crunch.",
    variants: [
      { size: "1kg", price: 331 },
      { size: "500g", price: 165 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL44",
    name: "Salted Caramelized Mixed Nuts No Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Luxury mixed nuts with sweet salted caramel coating.",
    variants: [
      { size: "1kg", price: 317 },
      { size: "500g", price: 159 },
      { size: "250g", price: 81 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL45",
    name: "Salted Caramelized Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Classic salted caramel peanuts for sweet snacking.",
    variants: [
      { size: "1kg", price: 108 },
      { size: "500g", price: 54 },
      { size: "250g", price: 34 },
      { size: "100g", price: 16 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL46",
    name: "Honey Roasted Almonds",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Crunchy almonds coated in golden honey flavour.",
    variants: [
      { size: "1kg", price: 297 },
      { size: "500g", price: 149 },
      { size: "250g", price: 77 },
      { size: "100g", price: 32 },
      { size: "50g", price: 22 },
    ],
  },
  {
    code: "CNL47",
    name: "Honey Roasted Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Sweet honey roasted cashews perfect for gifting and treats.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL48",
    name: "Honey Roasted Mixed Nuts No Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Premium mixed nuts with sweet honey roasted finish.",
    variants: [
      { size: "1kg", price: 317 },
      { size: "500g", price: 159 },
      { size: "250g", price: 81 },
      { size: "100g", price: 32 },
      { size: "50g", price: 17 },
    ],
  },
  {
    code: "CNL49",
    name: "Honey Roasted Peanuts",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Classic honey roasted peanuts with sweet crunchy coating.",
    variants: [
      { size: "1kg", price: 122 },
      { size: "500g", price: 61 },
      { size: "250g", price: 38 },
      { size: "100g", price: 20 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL50",
    name: "Honey Roasted Banana Chips",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Sweet crunchy banana chips with honey flavour.",
    variants: [
      { size: "1kg", price: 175 },
      { size: "500g", price: 88 },
      { size: "250g", price: 49 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL51",
    name: "Yoghurt Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Creamy yoghurt-coated cashews with sweet indulgent flavour.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL52",
    name: "Yoghurt Lemon Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Tangy lemon yoghurt cashews with refreshing sweetness.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL53",
    name: "Yoghurt Strawberry Cashews",
    category: "Caramelised, Honey & Yoghurt Treats",
    desc: "Strawberry yoghurt cashews perfect for sweet snacking.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
    {
    code: "CNL54",
    name: "Apple Rings",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sulphur-free Pink Lady apple rings for healthy snacking.",
    variants: [
      { size: "1kg", price: 432 },
      { size: "500g", price: 216 },
      { size: "250g", price: 115 },
      { size: "100g", price: 50 },
      { size: "50g", price: 28 },
    ],
  },
  {
    code: "CNL55",
    name: "Coconut Flakes",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Crunchy coconut flakes ideal for cereals, baking and smoothies.",
    variants: [
      { size: "1kg", price: 236 },
      { size: "500g", price: 118 },
      { size: "250g", price: 61 },
      { size: "100g", price: 27 },
      { size: "50g", price: 16 },
    ],
  },
  {
    code: "CNL56",
    name: "Coconut Desiccated",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Fine desiccated coconut perfect for baking and desserts.",
    variants: [
      { size: "1kg", price: 103 },
      { size: "500g", price: 55 },
      { size: "250g", price: 30 },
      { size: "100g", price: 16 },
      { size: "50g", price: 8 },
    ],
  },
  {
    code: "CNL57",
    name: "Cranberries",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sweet dried cranberries for snacking, salads and baking.",
    variants: [
      { size: "1kg", price: 230 },
      { size: "500g", price: 115 },
      { size: "250g", price: 61 },
      { size: "100g", price: 26 },
      { size: "50g", price: 14 },
    ],
  },
  {
    code: "CNL58",
    name: "Dried Fruit Mango Cheeks Imported",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Premium imported mango cheeks with tropical sweetness.",
    variants: [
      { size: "1kg", price: 446 },
      { size: "500g", price: 223 },
      { size: "250g", price: 119 },
      { size: "100g", price: 54 },
      { size: "50g", price: 29 },
    ],
  },
  {
    code: "CNL59",
    name: "Dried Fruit Mango Chunks A-Grade",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Soft mango chunks ideal for sweet healthy snacking.",
    variants: [
      { size: "1kg", price: 331 },
      { size: "500g", price: 165 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL60",
    name: "Dried Fruit Mango Strips A-Grade",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Premium mango strips packed with tropical flavour.",
    variants: [
      { size: "1kg", price: 412 },
      { size: "500g", price: 206 },
      { size: "250g", price: 108 },
      { size: "100g", price: 45 },
      { size: "50g", price: 24 },
    ],
  },
  {
    code: "CNL61",
    name: "Dried Fruit Mixed",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Classic mixed dried fruit blend including apples, peaches and apricots.",
    variants: [
      { size: "1kg", price: 189 },
      { size: "500g", price: 95 },
      { size: "250g", price: 52 },
      { size: "100g", price: 20 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL62",
    name: "Dried Fruit Peaches",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Naturally sweet dried peaches for healthy snacking.",
    variants: [
      { size: "1kg", price: 209 },
      { size: "500g", price: 105 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 15 },
    ],
  },
  {
    code: "CNL63",
    name: "Peeled Fruit Pear",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Soft dried pear pieces with natural sweetness.",
    variants: [
      { size: "1kg", price: 209 },
      { size: "500g", price: 105 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 15 },
    ],
  },
  {
    code: "CNL64",
    name: "Dried Fruit Turkish Apricots",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Premium Turkish apricots for snacking and platters.",
    variants: [
      { size: "1kg", price: 304 },
      { size: "500g", price: 152 },
      { size: "250g", price: 80 },
      { size: "100g", price: 34 },
      { size: "50g", price: 23 },
    ],
  },
  {
    code: "CNL65",
    name: "Dried Fruit Turkish Figs",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sweet Turkish figs with rich chewy texture.",
    variants: [
      { size: "1kg", price: 277 },
      { size: "500g", price: 138 },
      { size: "250g", price: 76 },
      { size: "100g", price: 32 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL66",
    name: "Fruit Flakes",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Colourful fruit flakes for cereals, baking and toppings.",
    variants: [
      { size: "1kg", price: 169 },
      { size: "500g", price: 84 },
      { size: "250g", price: 47 },
      { size: "100g", price: 22 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL67",
    name: "Goji Berries",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Superfood goji berries packed with flavour and nutrition.",
    variants: [
      { size: "1kg", price: 452 },
      { size: "500g", price: 226 },
      { size: "250g", price: 122 },
      { size: "100g", price: 59 },
      { size: "50g", price: 36 },
    ],
  },
  {
    code: "CNL68",
    name: "Luxurious Fruit Cake Mix",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Premium fruit cake mix for baking and festive treats.",
    variants: [
      { size: "1kg", price: 142 },
      { size: "500g", price: 71 },
      { size: "250g", price: 41 },
      { size: "100g", price: 17 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL69",
    name: "Mini Fruit Rolls",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Mini fruit rolls available in peach, berry, apricot, guava and mango flavours.",
variants: [
  { size: "25 Mix Pack", price: 0 },
  { size: "5 Mix Pack", price: 0 },
],
  },
  {
    code: "CNL70",
    name: "Mixed Medley Dried Fruit Strips",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Mixed dried fruit strips with sweet tropical flavour.",
    variants: [
      { size: "1kg", price: 182 },
      { size: "500g", price: 91 },
      { size: "250g", price: 50 },
      { size: "100g", price: 22 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL71",
    name: "Mebos Lollies Plain",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Traditional plain mebos lollies with tangy fruit flavour.",
    variants: [
      { size: "1kg", price: 128 },
      { size: "500g", price: 64 },
      { size: "250g", price: 36 },
      { size: "100g", price: 16 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL72",
    name: "Mebos Lollies Sugared",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sugared mebos lollies for nostalgic sweet snacking.",
    variants: [
      { size: "1kg", price: 128 },
      { size: "500g", price: 64 },
      { size: "250g", price: 36 },
      { size: "100g", price: 16 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL73",
    name: "Pitted Dates",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Soft pitted dates for snacking, smoothies and baking.",
    variants: [
      { size: "1kg", price: 74 },
      { size: "500g", price: 37 },
    ],
  },
  {
    code: "CNL74",
    name: "Pitted Prunes",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Naturally sweet pitted prunes with chewy texture.",
    variants: [
      { size: "1kg", price: 209 },
      { size: "500g", price: 105 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 15 },
    ],
  },
  {
    code: "CNL75",
    name: "Seedless Raisins",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Classic seedless raisins for baking and everyday snacking.",
    variants: [
      { size: "1kg", price: 149 },
      { size: "500g", price: 74 },
      { size: "250g", price: 43 },
      { size: "100g", price: 18 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL76",
    name: "Sugared Fruit Cubes",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Colourful sugared fruit cubes for baking and treats.",
    variants: [
      { size: "1kg", price: 135 },
      { size: "500g", price: 68 },
      { size: "250g", price: 38 },
      { size: "100g", price: 19 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL77",
    name: "Sugared Fruit Lollies",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sweet fruity lollies ideal for kids and party packs.",
    variants: [
      { size: "1kg", price: 135 },
      { size: "500g", price: 68 },
      { size: "250g", price: 38 },
      { size: "100g", price: 19 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL78",
    name: "Sultanas",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Sweet sultanas for cereals, baking and snacking.",
    variants: [
      { size: "1kg", price: 149 },
      { size: "500g", price: 74 },
      { size: "250g", price: 43 },
      { size: "100g", price: 18 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL79",
    name: "Tropical Mix",
    category: "Dried Fruit & Fruit Snacks",
    desc: "Tropical fruit mix with sweet exotic flavours.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
    {
    code: "CNL80",
    name: "Diced Berry Mix",
    category: "Diced Fruit Range",
    desc: "Colourful berry fruit cubes for snacking, baking and toppings.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL81",
    name: "Diced Blueberry",
    category: "Diced Fruit Range",
    desc: "Sweet blueberry fruit cubes packed with fruity flavour.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL82",
    name: "Diced Citrus Mix",
    category: "Diced Fruit Range",
    desc: "Tangy citrus fruit cubes ideal for baking and desserts.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL83",
    name: "Diced Fruit Mixed",
    category: "Diced Fruit Range",
    desc: "Mixed tropical diced fruit blend with kiwi, strawberry, papaya and pineapple.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL84",
    name: "Diced Gooseberry",
    category: "Diced Fruit Range",
    desc: "Sweet diced gooseberry pieces with vibrant fruity flavour.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL85",
    name: "Diced Greenberry",
    category: "Diced Fruit Range",
    desc: "Colourful greenberry cubes perfect for baking and sweet treats.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL86",
    name: "Diced Kiwi",
    category: "Diced Fruit Range",
    desc: "Sweet kiwi cubes ideal for baking, toppings and desserts.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL87",
    name: "Diced Papaya",
    category: "Diced Fruit Range",
    desc: "Soft papaya cubes packed with tropical sweetness.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL88",
    name: "Diced Passion Fruit",
    category: "Diced Fruit Range",
    desc: "Tangy passion fruit cubes for desserts, baking and snacking.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL89",
    name: "Diced Pineapple",
    category: "Diced Fruit Range",
    desc: "Sweet pineapple cubes with juicy tropical flavour.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL90",
    name: "Diced Strawberry",
    category: "Diced Fruit Range",
    desc: "Sweet strawberry fruit cubes for baking, desserts and treats.",
    variants: [
      { size: "1kg", price: 203 },
      { size: "500g", price: 101 },
      { size: "250g", price: 54 },
      { size: "100g", price: 24 },
      { size: "50g", price: 12 },
    ],
  },
  {
    code: "CNL91",
    name: "Chia Seeds",
    category: "Seeds & Health Pantry",
    desc: "Nutrient-rich chia seeds for smoothies, breakfast bowls and baking.",
    variants: [
      { size: "1kg", price: 223 },
      { size: "500g", price: 111 },
      { size: "250g", price: 61 },
      { size: "100g", price: 27 },
      { size: "50g", price: 15 },
    ],
  },
  {
    code: "CNL92",
    name: "Flax Seeds",
    category: "Seeds & Health Pantry",
    desc: "Healthy flax seeds ideal for cereals, smoothies and baking.",
    variants: [
      { size: "1kg", price: 103 },
      { size: "500g", price: 55 },
      { size: "250g", price: 30 },
      { size: "100g", price: 16 },
      { size: "50g", price: 8 },
    ],
  },
  {
    code: "CNL93",
    name: "Mixed Seeds",
    category: "Seeds & Health Pantry",
    desc: "Mixed chia, sesame, pumpkin and sunflower seeds for everyday wellness.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL94",
    name: "Pumpkin Seeds",
    category: "Seeds & Health Pantry",
    desc: "Crunchy pumpkin seeds packed with flavour and nutrients.",
    variants: [
      { size: "1kg", price: 236 },
      { size: "500g", price: 118 },
      { size: "250g", price: 61 },
      { size: "100g", price: 27 },
      { size: "50g", price: 16 },
    ],
  },
  {
    code: "CNL95",
    name: "Rolled Oats",
    category: "Seeds & Health Pantry",
    desc: "Classic rolled oats for breakfast, baking and healthy meals.",
    variants: [
      { size: "1kg", price: 68 },
      { size: "500g", price: 36 },
    ],
  },
  {
    code: "CNL96",
    name: "Sesame Seeds",
    category: "Seeds & Health Pantry",
    desc: "Sesame seeds for baking, cooking, toppings and salads.",
    variants: [
      { size: "1kg", price: 155 },
      { size: "500g", price: 78 },
      { size: "250g", price: 43 },
      { size: "100g", price: 19 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL97",
    name: "Sesame Seeds Coloured",
    category: "Seeds & Health Pantry",
    desc: "Colourful sesame seeds for baking, decorating and gourmet dishes.",
    variants: [
      { size: "1kg", price: 189 },
      { size: "500g", price: 95 },
      { size: "250g", price: 52 },
      { size: "100g", price: 20 },
      { size: "50g", price: 11 },
    ],
  },
  {
    code: "CNL98",
    name: "Sunflower Seeds",
    category: "Seeds & Health Pantry",
    desc: "Healthy sunflower seeds ideal for salads, baking and snacking.",
    variants: [
      { size: "1kg", price: 103 },
      { size: "500g", price: 55 },
      { size: "250g", price: 30 },
      { size: "100g", price: 16 },
      { size: "50g", price: 8 },
    ],
  },
  {
    code: "CNL99",
    name: "Chocolate Biscuits",
    category: "Chocolate & Candy Treats",
    desc: "Crunchy chocolate-coated biscuit bites for sweet snacking.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL100",
    name: "Chocolate Peanuts",
    category: "Chocolate & Candy Treats",
    desc: "Crunchy peanuts coated in smooth chocolate.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL101",
    name: "Chocolate Raisins",
    category: "Chocolate & Candy Treats",
    desc: "Juicy raisins coated in creamy chocolate goodness.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL102",
    name: "Chocolate Cashews",
    category: "Chocolate & Candy Treats",
    desc: "Premium chocolate-coated cashews with rich indulgent flavour.",
    variants: [
      { size: "1kg", price: 263 },
      { size: "500g", price: 132 },
      { size: "250g", price: 73 },
      { size: "100g", price: 35 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL103",
    name: "Giant Astros",
    category: "Chocolate & Candy Treats",
    desc: "Colourful chocolate candy treats for parties, kids and sharing.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL104",
    name: "Giant Speckled Eggs",
    category: "Chocolate & Candy Treats",
    desc: "Candy-coated chocolate eggs ideal for gifting and sharing.",
    variants: [
      { size: "1kg", price: 163 },
      { size: "500g", price: 82 },
      { size: "250g", price: 47 },
      { size: "100g", price: 20 },
      { size: "50g", price: 10 },
    ],
  },
  {
    code: "CNL105",
    name: "Chocolate Macadamia",
    category: "Chocolate & Candy Treats",
    desc: "Luxury chocolate-covered macadamias with buttery crunch.",
    variants: [
      { size: "1kg", price: 324 },
      { size: "500g", price: 162 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL106",
    name: "Cocoa Dusted Almonds",
    category: "Chocolate & Candy Treats",
    desc: "Cocoa-dusted almonds with rich gourmet chocolate flavour.",
    variants: [
      { size: "1kg", price: 324 },
      { size: "500g", price: 162 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL107",
    name: "Milkybar Almonds",
    category: "Chocolate & Candy Treats",
    desc: "Creamy white chocolate almonds for sweet indulgence.",
    variants: [
      { size: "1kg", price: 324 },
      { size: "500g", price: 162 },
      { size: "250g", price: 84 },
      { size: "100g", price: 34 },
      { size: "50g", price: 18 },
    ],
  },
  {
    code: "CNL108",
    name: "Pink and White Almonds",
    category: "Chocolate & Candy Treats",
    desc: "Classic candy-coated almonds for celebrations and gifting.",
    variants: [
      { size: "1kg", price: 286 },
      { size: "500g", price: 143 },
      { size: "250g", price: 74 },
      { size: "100g", price: 33 },
      { size: "50g", price: 20 },
    ],
  },
  {
    code: "CNL109",
    name: "Pink and White Peanuts",
    category: "Chocolate & Candy Treats",
    desc: "Sweet candy-coated peanuts for parties, treats and sharing.",
    variants: [
      { size: "1kg", price: 135 },
      { size: "500g", price: 68 },
      { size: "250g", price: 38 },
      { size: "100g", price: 19 },
      { size: "50g", price: 9 },
    ],
  },
  {
    code: "CNL110",
    name: "Pink and White Cachous",
    category: "Chocolate & Candy Treats",
    desc: "Traditional crunchy candy treats with nostalgic flavour.",
    variants: [
      { size: "1kg", price: 89 },
      { size: "500g", price: 54 },
    ],
  },
  {
    code: "CNL111",
    name: "Squeeze Bottle Honey",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Pure local honey in an easy-to-use squeeze bottle.",
    variants: [
      { size: "500g", price: 101 },
    ],
  },
  {
    code: "CNL112",
    name: "CrazyBee Local Honey Bucket",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Large family-size bucket of premium local honey.",
    variants: [
      { size: "1.4kg", price: 270 },
    ],
  },
  {
    code: "CNL113",
    name: "CrazyBee Local Honey Glass Bottle",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Premium local honey in elegant glass packaging.",
    variants: [
      { size: "500g", price: 115 },
    ],
  },
  {
    code: "CNL115",
    name: "Chevro",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Traditional savoury snack mix ideal for entertaining.",
    variants: [
      { size: "1kg", price: 243 },
      { size: "500g", price: 122 },
      { size: "300g", price: 79 },
    ],
  },
  {
    code: "CNL116",
    name: "Murku Plain / Spring Onion",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Crunchy traditional savoury snack with authentic flavour.",
    variants: [
      { size: "Pack", price: 41 },
    ],
  },
  {
    code: "CNL117",
    name: "Sev and Nuts Plain / Hot",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Classic savoury sev snack mix with crunchy nuts.",
    variants: [
      { size: "Pack", price: 41 },
    ],
  },
  {
    code: "CNL118",
    name: "Sev Plain Without Nuts",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Traditional crunchy sev snack perfect for sharing.",
    variants: [
      { size: "Pack", price: 41 },
    ],
  },
  {
    code: "CNL119",
    name: "Soft Ghantia",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Traditional soft savoury snack ideal for platters and tea time.",
    variants: [
      { size: "1kg", price: 216 },
      { size: "250g", price: 54 },
    ],
  },
  {
    code: "CNL120",
    name: "Sweet Sticks",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Sweet crunchy snack sticks perfect for entertaining.",
    variants: [
      { size: "1kg", price: 216 },
      { size: "250g", price: 54 },
    ],
  },
  {
    code: "CNL121",
    name: "Fried Peas",
    category: "Honey, Speciality & Savoury Snacks",
    desc: "Crunchy fried peas with savoury flavour and texture.",
    variants: [
      { size: "1kg", price: 216 },
      { size: "250g", price: 54 },
    ],
  },
  {
    code: "CNL122",
    name: "HealFuel Ready Mix Talbina",
    category: "Health Mixes & Breakfast Range",
    desc: "Healthy ready-mix barley breakfast packed with nutrition.",
    variants: [
      { size: "Pack", price: 81 },
    ],
  },
  {
    code: "CNL123",
    name: "Plain Talbina Barley Porridge",
    category: "Health Mixes & Breakfast Range",
    desc: "Traditional barley porridge mix for healthy breakfasts.",
    variants: [
      { size: "Pack", price: 68 },
    ],
  },
];
function SnackNotification({ notification, onClose }) {
  if (!notification) return null;

  const type = notification.type || "info";

  const titles = {
    success: "Success",
    error: "Something Went Wrong",
    warning: "Attention",
    info: "Notification",
  };

  const symbols = {
    success: "\u2713",
    error: "!",
    warning: "!",
    info: "i",
  };

  return (
    <div className="snack-notification-overlay">
      <div
        className={`snack-notification-box snack-notification-${type}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="snack-notification-title"
        aria-describedby="snack-notification-message"
      >
        <div className="snack-notification-header">
          THE SNACK MERCHANT
        </div>

        <div className="snack-notification-body">
          <div className="snack-notification-icon">
            {symbols[type]}
          </div>

          <h2 id="snack-notification-title">
            {notification.title || titles[type]}
          </h2>

          <p id="snack-notification-message">
            {notification.message}
          </p>

          <button
            type="button"
            className="snack-notification-button"
            onClick={onClose}
            autoFocus
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
export default function App() {
  const [notification, setNotification] = useState(null);
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
const [adminPinInput, setAdminPinInput] = useState("");

const showNotification = (message, type = "info", title = "") => {
  setNotification({
    message: String(message),
    type,
    title,
  });
};

const closeNotification = () => {
  setNotification(null);
};
  // Clearance preview is opt-in locally; it does not activate the live promotion.
  const localClearancePreview = ['localhost', '127.0.0.1'].includes(window.location.hostname);
 const [showClearanceWelcome, setShowClearanceWelcome] = useState(() =>
  NOVEMBER_CAMPAIGN_ACTIVE && new URLSearchParams(window.location.search).get('clearancePreview') !== '1' &&
  sessionStorage.getItem('clearance-preview-dismissed') !== '1'
);
  const dismissClearanceWelcome = () => {
    sessionStorage.setItem('clearance-preview-dismissed', '1');
    setShowClearanceWelcome(false);
  };
  const [showClearancePreview, setShowClearancePreview] = useState(
    () => NOVEMBER_CAMPAIGN_ACTIVE && new URLSearchParams(window.location.search).get('clearancePreview') === '1'
  );
  const [clearanceProducts, setClearanceProducts] = useState([]);
  const [catalogueSpecials, setCatalogueSpecials] = useState([]);

useEffect(() => {
  if (!NOVEMBER_CAMPAIGN_ACTIVE) return;
  let active = true;

  const loadCatalogueSpecials = async () => {
    try {
      const response = await axios.get(
        `${API_BASE_URL}/clearance-products`
      );

      if (active) {
        setCatalogueSpecials(
          Array.isArray(response.data?.products)
            ? response.data.products
            : []
        );
      }
    } catch (error) {
      console.error(
        "November Specials pricing unavailable:",
        error
      );

      if (active) {
        setCatalogueSpecials([]);
      }
    }
  };

  loadCatalogueSpecials();

  return () => {
    active = false;
  };
}, []);
  const [clearanceDetailsOpen, setClearanceDetailsOpen] = useState(false);
  const [clearanceCart, setClearanceCart] = useState({});
  const [clearanceCustomer, setClearanceCustomer] = useState({customerName:'',customerPhone:'',customerEmail:'',orderType:'Collection',deliveryAddress:'',customerNotes:'',paymentMethod:'EFT'});
  const [clearanceSubmitting, setClearanceSubmitting] = useState(false);
  const [clearanceReceipt, setClearanceReceipt] = useState(null);
 ;
  const [clearanceCheckoutEnabled, setClearanceCheckoutEnabled] = useState(NOVEMBER_CAMPAIGN_ACTIVE);
  const clearanceSelected = clearanceProducts.filter(p => (clearanceCart[p.id] || 0) > 0);
  const clearanceSubtotal = clearanceSelected.reduce((sum,p) => sum + Number(p.promotional_price) * clearanceCart[p.id], 0);
  const clearanceWeight = clearanceSelected.reduce((sum,p) => sum + (Number.parseInt(p.pack_size,10)||0) * clearanceCart[p.id]/1000, 0);
  const clearanceDelivery = clearanceCustomer.orderType === 'Delivery' ? (DELIVERY_TIERS.find(t=>clearanceWeight <= t.maxKg)?.fee ?? null) : 0;
  const clearanceTotal = clearanceDelivery === null ? null : clearanceSubtotal + clearanceDelivery;
  const setClearanceField = (field,value) => setClearanceCustomer(prev => ({...prev,[field]:value}));
  const addClearance = (p, delta) => setClearanceCart(prev => ({...prev,[p.id]:Math.max(0,Math.min(Number(p.available_quantity), (prev[p.id]||0)+delta))}));
  const submitClearanceOrder = async (event) => {
    event.preventDefault();
    if (!clearanceCheckoutEnabled || clearanceSubmitting || !clearanceSelected.length || clearanceDelivery === null) return;
    setClearanceSubmitting(true); setClearanceError('');
    try {
      const response = await fetch(`${API_BASE_URL}/clearance-orders`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        ...clearanceCustomer,
        items: clearanceSelected.map(p=>({clearanceProductId:p.id,qty:clearanceCart[p.id]}))
      })});
      const data = await response.json();
      if (!response.ok || !data.success || !data.order) throw new Error(data.error || 'Could not reserve clearance stock.');
      setClearanceReceipt(data.order);
      sessionStorage.setItem('snackMerchantClearanceReceipt', JSON.stringify(data.order));
      setClearanceCart({});
      setClearanceCustomer({customerName:'',customerPhone:'',customerEmail:'',orderType:'Collection',deliveryAddress:'',customerNotes:'',paymentMethod:'EFT'});
      setClearanceDetailsOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (clearanceCustomer.paymentMethod === 'PayFast') {
        const linkResponse = await fetch(`${API_BASE_URL}/orders/${data.order.id}/create-payment-link`,{method:'POST'});
        const linkData = await linkResponse.json();
        if (!linkResponse.ok || !linkData.paymentUrl) throw new Error(`Order ${data.order.order_number} reserved, but PayFast link could not be created. Contact us before retrying.`);
        window.location.assign(linkData.paymentUrl);
      }
    } catch (err) {setClearanceError(err.message || 'Clearance checkout unavailable.');}
    finally {setClearanceSubmitting(false);}
  };
  const [clearanceLoading, setClearanceLoading] = useState(false);
  const [clearanceError, setClearanceError] = useState('');
  useEffect(() => {
    if (!NOVEMBER_CAMPAIGN_ACTIVE || !showClearancePreview) return;
    let active = true;
    setClearanceLoading(true);
    fetch(`${API_BASE_URL}/clearance-products`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Clearance catalogue unavailable');
        return response.json();
      })
      .then((data) => {
        if (active) setClearanceProducts(Array.isArray(data.products) ? data.products : []);
      })
      .catch(() => { if (active) setClearanceError('Could not load specials.'); })
      .finally(() => { if (active) setClearanceLoading(false); });
    return () => { active = false; };
  }, [showClearancePreview]);
  // Exact packet photographs supplied in public/website (Vite public assets).
  const clearanceImageFor = (product) => {
    const name = String(product.product_name || '').toLowerCase();
    const pack = String(product.pack_size || '').toLowerCase();
    let filename = '';
    if (name.includes('peanuts blanched salted')) {
      filename = pack === '250g' ? '250g Peantus Salted.png' : '100g Salted Peanuts.png';
    } else if (name.includes('peanuts and raisins')) {
      filename = pack === '250g' ? '250g Peanuts and Raisins.png' : '100g Peanuts and Raisins.png';
    } else if (name.includes('mango chunks')) {
      filename = pack === '500g' ? '500g Mango Chunks.png' : pack === '250g' ? '250g Mango Chunks.png' : '100g Mango Chunks.png';
    } else if (name.includes('mixed nuts roasted salted')) {
      filename = '100g Mixed Nuts Roasted and Salted.png';
    } else if (name.includes('chocolate macadamia')) {
      filename = '100g_250g Chocolate Macadamia.png';
    }
    return filename ? `/website/${encodeURIComponent(filename)}` : null;
  };
  const clearancePreviewContent = () => (
    <div className="clearance-preview-page clearance-compact-page">
      <style>{`
        .clearance-compact-page{width:min(1200px,calc(100vw - 48px));max-width:none;box-sizing:border-box;margin-left:50%;margin-right:0;transform:translateX(-50%);padding:24px;min-height:unset}
        .clearance-compact-page .clearance-preview-heading{padding:18px 16px;border-radius:12px}
        .clearance-compact-page .clearance-preview-heading h1{font-size:clamp(26px,3.2vw,38px);margin:6px 0}
        .clearance-compact-page .clearance-sale{font-size:19px;margin:5px 0}
        .clearance-compact-page .clearance-preview-heading p{margin:7px 0}
        .clearance-compact-page .clearance-preview-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:20px 0}
        .clearance-compact-page .clearance-preview-card{padding:14px;border-radius:9px}
        .clearance-compact-page .clearance-preview-card h2{font-size:16px;line-height:1.3;margin:0 0 6px}
        .clearance-compact-page .clearance-product-photo{height:210px;width:100%;display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid #eee3cc;border-radius:8px;margin-bottom:12px;overflow:hidden}
        .clearance-compact-page .clearance-product-photo img{display:block;width:100%;height:100%;object-fit:contain;padding:8px;box-sizing:border-box}

        .clearance-compact-page .clearance-preview-card p{margin:6px 0;font-size:13px}
        .clearance-compact-page .clearance-preview-card strong{font-size:19px}
        .clearance-compact-page .clearance-quantity{margin-top:9px;gap:9px}
        .clearance-compact-page .clearance-checkout{padding:16px 20px;margin:14px 0}
        .clearance-compact-page .clearance-checkout h2{margin:0 0 8px;font-size:20px}
        .clearance-compact-page .clearance-checkout form{max-width:none;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;text-align:left}
        .clearance-compact-page .clearance-checkout form label{font-size:13px}
        .clearance-compact-page .clearance-checkout form input,.clearance-compact-page .clearance-checkout form select,.clearance-compact-page .clearance-checkout form textarea{width:100%;box-sizing:border-box;min-height:38px;padding:8px;font-size:14px}
        .clearance-compact-page .clearance-checkout form textarea{min-height:56px}
        .clearance-compact-page .clearance-full-row{grid-column:1/-1}
        .clearance-compact-page .clearance-open-details{background:#111;color:#d4af37;border:1px solid #d4af37;border-radius:8px;padding:10px 18px;margin-top:10px}
        .clearance-compact-page .clearance-preview-note{font-size:12px;margin:5px 0}
        @media(min-width:651px) and (max-width:900px){.clearance-compact-page .clearance-preview-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
        @media(max-width:650px){.clearance-compact-page{width:calc(100vw - 20px);padding:12px 10px 30px}.clearance-compact-page .clearance-checkout form{grid-template-columns:1fr}.clearance-compact-page .clearance-preview-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.clearance-compact-page .clearance-preview-card{padding:10px}.clearance-compact-page .clearance-preview-card h2{font-size:14px}.clearance-compact-page .clearance-product-photo{height:155px}}
      `}</style>
      <p style={{textAlign:'center',fontWeight:700,fontSize:12,margin:'0 0 10px'}}>NOVEMBER CLEARANCE — 30% OFF</p>
      <header className="clearance-preview-heading">
        <span className="clearance-eyebrow">THE SNACK MERCHANT</span>
        <h1>Shop the Specials</h1>
        <p className="clearance-sale">30% OFF CLEARANCE SPECIALS</p>
        <strong>WHILE STOCKS LAST!</strong>
        <p>Best Before: 25 November 2026</p>
      </header>
      {clearanceLoading && <p>Loading specials…</p>}
      {clearanceError && <p role="alert" style={{padding:12,border:'1px solid #d4af37',borderRadius:8}}>Could not load specials from the backend. This is a data connection issue, not a page layout issue.</p>}
      {!clearanceLoading && !clearanceError && clearanceProducts.length === 0 && <p>These specials are not available yet.</p>}
      {!clearanceReceipt && <div className="clearance-preview-grid">
        {clearanceProducts.map(product => (
          <article className="clearance-preview-card" key={product.id}>
            {clearanceImageFor(product) && (
              <div className="clearance-product-photo">
                <img src={clearanceImageFor(product)} alt={`${product.product_name} ${product.pack_size} packet`} loading="lazy" />
              </div>
            )}
            <h2>{product.product_name}</h2>
            <p>
  {product.pack_size} ·{" "}
  {!product.stock_availability_verified
    ? "Stock temporarily unavailable"
    : Number(product.available_quantity) > 0
      ? `${product.available_quantity} packs available`
      : "Sold out"}
</p>
            <p><s>R{Number(product.retail_price).toFixed(2)}</s> <strong>R{Number(product.promotional_price).toFixed(2)}</strong></p>
            <div className="clearance-quantity">
              <button type="button" onClick={()=>addClearance(product,-1)} disabled={!clearanceCart[product.id]}>−</button>
              <span>{clearanceCart[product.id]||0}</span>
              <button type="button" onClick={()=>addClearance(product,1)} disabled={Number(product.available_quantity)<= (clearanceCart[product.id]||0)}>+</button>
            </div>
          </article>
        ))}
      </div>}
      {!clearanceReceipt && <section className="clearance-checkout">
        <h2>Your Specials Basket</h2>
        {clearanceSelected.length === 0 ? <p style={{margin:'6px 0'}}>Select products above to build your basket.</p> : clearanceSelected.map(p=><p key={p.id} style={{margin:'5px 0'}}>{p.product_name} · {p.pack_size} × {clearanceCart[p.id]} — R{(Number(p.promotional_price)*clearanceCart[p.id]).toFixed(2)}</p>)}
        <p style={{margin:'8px 0',fontWeight:700}}>Subtotal: R{clearanceSubtotal.toFixed(2)}</p>
        <button className="clearance-open-details" type="button" onClick={()=>setClearanceDetailsOpen(v=>!v)} aria-expanded={clearanceDetailsOpen}>
          {clearanceDetailsOpen ? 'Hide checkout details' : 'View checkout details'}
        </button>
        {clearanceDetailsOpen && <form onSubmit={submitClearanceOrder} style={{marginTop:14}}>
          <label>Full name<input required value={clearanceCustomer.customerName} onChange={e=>setClearanceField('customerName',e.target.value)}/></label>
          <label>Phone<input required value={clearanceCustomer.customerPhone} onChange={e=>setClearanceField('customerPhone',e.target.value)}/></label>
          <label>Email<input type="email" value={clearanceCustomer.customerEmail} onChange={e=>setClearanceField('customerEmail',e.target.value)}/></label>
          <label>Fulfilment<select value={clearanceCustomer.orderType} onChange={e=>setClearanceField('orderType',e.target.value)}><option value="Collection">Collection</option><option value="Delivery">PUDO Delivery</option></select></label>
          {clearanceCustomer.orderType === 'Delivery' && <label className="clearance-full-row">Delivery address<textarea required value={clearanceCustomer.deliveryAddress} onChange={e=>setClearanceField('deliveryAddress',e.target.value)}/></label>}
          <label>Payment<select value={clearanceCustomer.paymentMethod} onChange={e=>setClearanceField('paymentMethod',e.target.value)}><option value="EFT">EFT</option><option value="PayFast">PayFast</option></select></label>
          <label>Order notes<textarea value={clearanceCustomer.customerNotes} onChange={e=>setClearanceField('customerNotes',e.target.value)}/></label>
          <p className="clearance-full-row" style={{margin:0}}>Delivery: {clearanceDelivery===null?'Weight exceeds 20 kg':`R${clearanceDelivery.toFixed(2)}`} · <strong>Total: {clearanceTotal===null?'Unavailable':`R${clearanceTotal.toFixed(2)}`}</strong></p>
          <button className="clearance-full-row" type="submit" disabled={!clearanceCheckoutEnabled || clearanceSubmitting || !clearanceSelected.length || clearanceDelivery===null}>{clearanceSubmitting?'Processing…':'Place Clearance Order'}</button>
          {!clearanceCheckoutEnabled && <p className="clearance-preview-note clearance-full-row">Preview only — checkout disabled until payment and stock testing passes.</p>}
        </form>}
      </section>}
      {clearanceReceipt && <section role="status" aria-live="polite" className="clearance-checkout" style={{maxWidth:760,margin:'28px auto',textAlign:'center',padding:'28px 20px',border:'2px solid #d4af37',borderRadius:12,background:'#fff'}}>
        <div style={{fontSize:44,color:'#8a6a10'}} aria-hidden="true">✓</div>
        <h2 style={{color:'#111',fontSize:28,margin:'8px 0'}}>Order Placed Successfully</h2>
        <p style={{fontSize:18,fontWeight:700,color:'#8a6a10'}}>Awaiting {clearanceReceipt.payment_method === 'EFT' ? 'EFT' : 'PayFast'} Payment</p>
        <p>Your November Clearance order has been received and your stock is reserved for the payment window.</p>
        <p><strong>Order number:</strong> {clearanceReceipt.order_number}</p>
        <p><strong>Amount due:</strong> R{Number(clearanceReceipt.total_amount).toFixed(2)}</p>
        {clearanceReceipt.payment_method === 'EFT' ? <div style={{margin:'20px auto',padding:18,background:'#f7f3e9',borderRadius:8,lineHeight:1.8}}>
          <h3 style={{margin:'0 0 8px'}}>EFT Payment Details</h3>
          <p style={{margin:0}}>Please pay within 24 hours. Payment is not yet confirmed.</p>
          <p><strong>Bank:</strong> {EFT_BANK}<br/><strong>Account:</strong> {EFT_ACCOUNT_NAME}<br/><strong>Account number:</strong> {EFT_ACCOUNT_NUMBER}<br/><strong>Branch:</strong> {EFT_BRANCH_CODE}</p>
          <p><strong>Payment reference:</strong><br/><span style={{fontWeight:700,overflowWrap:'anywhere'}}>{clearanceReceipt.order_number}</span></p>
          <button type="button" onClick={() => navigator.clipboard?.writeText(clearanceReceipt.order_number)}>Copy Payment Reference</button>
          <p>Send proof of payment to WhatsApp 068 759 7884 for verification.</p>
          <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(`November Clearance EFT proof of payment for order ${clearanceReceipt.order_number}, amount R${Number(clearanceReceipt.total_amount).toFixed(2)}. I will attach my proof of payment.`)}`} target="_blank" rel="noopener noreferrer">Open WhatsApp to Send Proof of Payment</a>
        </div> : <p>Payment has not yet been confirmed. If you cancelled PayFast, contact us with your order number before placing another order.</p>}
        <p style={{fontSize:13}}>Please keep your order number. A new-order notification is not confirmation of payment.</p>
        <button type="button" onClick={() => {sessionStorage.removeItem('snackMerchantClearanceReceipt');setClearanceReceipt(null);setClearanceCustomer({customerName:'',customerPhone:'',customerEmail:'',orderType:'Collection',deliveryAddress:'',customerNotes:'',paymentMethod:'EFT'});setClearanceCart({});setClearanceDetailsOpen(false);}}>Place Another Clearance Order</button>
      </section>}
      <button
  type="button"
  onClick={() => {
    sessionStorage.removeItem("snackMerchantClearanceReceipt");
    setClearanceReceipt(null);
    setClearanceCart({});
    setClearanceCustomer({
      customerName: "",
      customerPhone: "",
      customerEmail: "",
      orderType: "Collection",
      deliveryAddress: "",
      customerNotes: "",
      paymentMethod: "EFT",
    });
    setClearanceDetailsOpen(false);
    setShowClearancePreview(false);
  }}
>
  Back to Website
</button>
    </div>
  );
  const PROMOTION_VERSION = "PROMO-004";

  const [showPromotionPopup, setShowPromotionPopup] = useState(false);
  const [showManualOrderForm, setShowManualOrderForm] = useState(false);
const [manualOrder, setManualOrder] = useState({
  order_number: "",

  customer_name: "",
  customer_phone: "",
  customer_email: "",
  customer_vat_number: "",

  items: [
    {
      name: "",
      size: "",
      qty: 1,
      price: "",
    },
  ],
});
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
  const storageKey = `promotion-${PROMOTION_VERSION}`;
  const cookieKey = `${storageKey}=`;

  let lastClosed = localStorage.getItem(storageKey);

  // Cookie fallback
  if (!lastClosed) {
    const cookie = document.cookie
      .split("; ")
      .find((row) => row.startsWith(cookieKey));

    if (cookie) {
      lastClosed = cookie.split("=")[1];
    }
  }

  if (!lastClosed) {
    setShowPromotionPopup(true);
    return;
  }

  const sevenDays = 7 * 24 * 60 * 60 * 1000;

  if (Date.now() - Number(lastClosed) > sevenDays) {
    setShowPromotionPopup(true);
  }
}, []);
// SEO metadata for category pages
useEffect(() => {
  const seoPages = {
    "/premium-nuts": {
      title: "Buy Nuts Online South Africa | Premium Nuts | The Snack Merchant",
      description:
        "Shop premium nuts online including cashews, almonds, macadamias, peanuts and mixed nuts. Nationwide delivery across South Africa and collection in Centurion.",
    },
    "/dried-fruit": {
      title: "Buy Dried Fruit Online South Africa | The Snack Merchant",
      description:
        "Shop dried fruit and fruit snacks online from The Snack Merchant. Quality dried fruit with nationwide delivery across South Africa and collection in Centurion.",
    },
    "/seeds-health": {
      title: "Seeds & Healthy Snacks Online South Africa | The Snack Merchant",
      description:
        "Shop seeds and healthy pantry snacks online from The Snack Merchant. Nationwide delivery across South Africa and collection in Centurion.",
    },
    "/chocolate-yoghurt": {
      title: "Chocolate & Yoghurt Treats Online | The Snack Merchant",
      description:
        "Shop chocolate and yoghurt-coated treats online from The Snack Merchant. Delicious snack treats delivered nationwide across South Africa.",
    },
    "/honey": {
      title: "Buy Honey Online South Africa | The Snack Merchant",
      description:
        "Shop quality honey online from The Snack Merchant with nationwide delivery across South Africa and collection available in Centurion.",
    },
    "/gift-packs": {
      title: "Corporate Gifts & Snack Gift Packs South Africa | The Snack Merchant",
      description:
        "Shop snack gift packs, nut and dried fruit gifts and corporate gifting options from The Snack Merchant. Nationwide delivery across South Africa.",
    },
  };

  const seo = seoPages[location.pathname];

 if (seo) {
  document.title = seo.title;

  const description = document.querySelector('meta[name="description"]');
  if (description) {
    description.setAttribute("content", seo.description);
  }

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute(
      "href",
      `https://www.thesnackmerchant.co.za${location.pathname}`
    );
  }
} else {
  document.title =
    "The Snack Merchant | Nuts, Dried Fruit, Corporate Gifts & Snack Packs South Africa";

  const description = document.querySelector('meta[name="description"]');
  if (description) {
    description.setAttribute(
      "content",
      "Shop premium nuts, dried fruit, seeds, trail mixes, corporate gifts, snack packs, school snack packs, hampers and gourmet treats. Nationwide delivery across South Africa. Collection available in Centurion."
    );
  }

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute(
      "href",
      "https://www.thesnackmerchant.co.za/"
    );
  }
}
}, [location.pathname]);
  const [showShop, setShowShop] = useState(false);
  const [legacyCheckout, setLegacyCheckout] = useState(false);
  const [shoppingScroll, setShoppingScroll] = useState(0);
  useEffect(() => { if (!showShop) setLegacyCheckout(false); }, [showShop]);
  const [activeCategory, setActiveCategory] = useState("All");
  const [activeStock, setActiveStock] = useState("All Stock");
  const [search, setSearch] = useState("");
    const [cart, setCart] = useState([]);
  const basketKey = ISOLATED_INTEGRATION ? BASKET_KEY + '-fixture' : BASKET_KEY;
  const basketTimestamp = useRef(0);
  const hydratedBasket = useRef(false);
  const [basketReady, setBasketReady] = useState(false);
  const [pricingReady, setPricingReady] = useState(false);
  const [basketNotice, setBasketNotice] = useState("");
  const submissionLock = useRef(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const recoveryStorageKey = recoveryKey(ISOLATED_INTEGRATION);
  const [recoveryState, setRecoveryState] = useState(() => {
    if (!RECOVERY_ENABLED) return {active:null,recent:[]};
    try { return readRecovery(localStorage,recoveryStorageKey); }
    catch { return {active:null,recent:[],storageError:true}; }
  });
  const recoverySnapshot = useRef(null);
  const [staleCheckout, setStaleCheckout] = useState(false);
  useEffect(()=>{if(RECOVERY_ENABLED){try{recoverySnapshot.current=localStorage.getItem(recoveryStorageKey);}catch{setStaleCheckout(true);}}},[]);
  const [recoveryRetry, setRecoveryRetry] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const recoveryAutoChecked = useRef(false);
  useEffect(() => {
    if (!RECOVERY_ENABLED) return;
    const sync = e => { if(e.key===recoveryStorageKey||e.key===null){
      try {setRecoveryState(readRecovery(localStorage,recoveryStorageKey));setRecoveryRetry(false);if(localStorage.getItem(recoveryStorageKey)!==recoverySnapshot.current)setStaleCheckout(true);}
      catch {setRecoveryState({active:null,recent:[],storageError:true});}
    }};
    window.addEventListener('storage',sync);return ()=>window.removeEventListener('storage',sync);
  },[recoveryStorageKey]);

  const [pendingReference, setPendingReference] = useState(() => {
    try { return ISOLATED_INTEGRATION ? "" : localStorage.getItem("tsm-pending-order-reference") || ""; } catch { return ""; }
  });
  const [checkoutBlocked, setCheckoutBlocked] = useState(() => {
    if (ISOLATED_INTEGRATION) return "";
    try { return localStorage.getItem("pendingPayfastOrderId") || localStorage.getItem("tsm-order-submission-uncertain") ? "A previous order may already have been saved. Please contact us on WhatsApp 068 759 7884 before placing another order or attempting payment again." : ""; } catch { return ""; }
  });
  const [selectedProductOptions, setSelectedProductOptions] = useState({});
  const [selectedImage, setSelectedImage] = useState(null);
  const [selectedCategoryPage, setSelectedCategoryPage] = useState(null);
  useEffect(() => {
  const pathToCategory = {
    "/premium-nuts": "premium-nuts",
    "/dried-fruit": "dried-fruit",
    "/seeds-health": "seeds-health",
    "/chocolate-yoghurt": "chocolate-yoghurt",
    "/honey": "honey",
    "/gift-packs": "gift-packs",
  };

 const categoryFromPath = pathToCategory[location.pathname];
 
if (categoryFromPath) {
  setShowShop(false);
  setSelectedCategoryPage(categoryFromPath);
  setTimeout(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }), 0);
} else {
  setSelectedCategoryPage(null);
  setShowShop(false);
}

}, [location.pathname]);

  const [customer, setCustomer] = useState({
  name: "",
  phone: "",
  email: "",
  orderType: "",
  address: "",
  notes: "",
});
const [productImages, setProductImages] = useState({});
const [productStock, setProductStock] = useState({});
// MAIN stock is authoritative for customer-facing availability.
const [mainStockAvailability, setMainStockAvailability] = useState(null);
const CUSTOMER_STOCK_CODE_MAP = {
  CNL02: { Flakes: "TSM02", Ground: "TSM02-1", Slivered: "TSM02-2" },
  CNL03: { Sprinkles: "TSM03", Nibs: "TSM03-1" },
  CNL08: { Raw: "TSM08", Salted: "TSM08-1", "Peri-Peri": "TSM08-2" },
  CNL24: { Raw: "TSM24", Salted: "TSM24-1", "Peri-Peri": "TSM24-2" },
  CNL25: { BBQ: "TSM25", "Tomato Chilli": "TSM25-1" },
  CNL26: { Salted: "TSM26", "Peri-Peri": "TSM26-1" },
  CNL116: { Plain: "TSM116", "Spring Onion": "TSM116-1" },
  CNL117: { Plain: "TSM117", Hot: "TSM117-1" },
};
const normalizeMainStockPack = (value, unit) =>
  String(unit === undefined ? (value ?? "") : `${value ?? ""}${unit ?? ""}`)
    .trim().toLowerCase().replace(/\\s+/g, "");
const customerMainStockStatus = (code, option, size) => {
  const mapped = CUSTOMER_STOCK_CODE_MAP[code];
  const productCode = mapped
    ? mapped[option || ""]
    : String(code || "").replace(/^CNL/, "TSM");
  if (!productCode || !Array.isArray(mainStockAvailability)) return null;
  const variant = mainStockAvailability.find((item) =>
    String(item.product_code || "").toUpperCase() === productCode.toUpperCase() &&
    normalizeMainStockPack(item.pack_size_value, item.pack_size_unit) ===
      normalizeMainStockPack(size)
  );
    // Preserve existing fallback when no matching Stock Control variant exists.
  if (!variant) return null;

  // Do not offer deactivated products as available on order.
  if (!variant.is_active) return "Seasonal";

  // Only zero physical stock requires a customer-facing availability message.
  return Number(variant.quantity_on_hand) <= 0
    ? "Available on Order"
    : "In Stock";
};
const getCatalogueSpecial = (code, option, size) => {
  if (!NOVEMBER_CAMPAIGN_ACTIVE) return null;
  const mapped = CUSTOMER_STOCK_CODE_MAP[code];

  const productCode = mapped
    ? mapped[option || ""]
    : String(code || "").replace(/^CNL/, "TSM");

  if (!productCode) return null;

  const stockVariant = (mainStockAvailability || []).find(
    (item) =>
      String(item.product_code || "").toUpperCase() ===
        productCode.toUpperCase() &&
      normalizeMainStockPack(
        item.pack_size_value,
        item.pack_size_unit
      ) === normalizeMainStockPack(size)
  );

  // Match the exact stock variant where available. For the November promotion,
  // use the named catalogue item as a fallback when the MAIN stock lookup
  // has not loaded or cannot resolve a flavour-specific variant.
  // This does not invent a price: only the backend's active specials qualify.
  const expectedSpecialName = {
    CNL24: {
      Salted: "peanuts blanched salted",
    },
  }[code]?.[option || ""];

  return (
    catalogueSpecials.find((special) => {
      const sameStockVariant =
        Boolean(stockVariant?.variant_id && special.stock_variant_id) &&
        String(special.stock_variant_id).toLowerCase() ===
          String(stockVariant.variant_id).toLowerCase();
      const sameNamedSpecial =
        Boolean(expectedSpecialName) &&
        String(special.product_name || "").trim().toLowerCase() === expectedSpecialName &&
        normalizeMainStockPack(special.pack_size) === normalizeMainStockPack(size);

      return (
        (sameStockVariant || sameNamedSpecial) &&
        Number(special.available_quantity) >= 0 &&
        Number(special.promotional_price) >= 0 &&
        Number(special.promotional_price) < Number(special.retail_price)
      );
    }) || null
  );
};
const [productPricing, setProductPricing] = useState({});
const [isAdmin, setIsAdmin] = useState(false);
const [adminAuthBusy, setAdminAuthBusy] = useState(false);
const [adminSessionReady, setAdminSessionReady] = useState(false);

const loginAdministrator = async (pin) => {
  if (!adminSessionReady || adminAuthBusy) {
    showNotification(
      "Please wait for the previous Admin session to close.",
      "warning",
      "Admin Security"
    );
    return false;
  }

  setAdminAuthBusy(true);

  try {
    const response = await fetch(`${API_BASE_URL}/admin-auth/login`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ pin }),
    });

    if (!response.ok) {
      throw new Error("Administrator login failed");
    }

    const data = await response.json();

    if (data.authenticated !== true) {
      throw new Error("Administrator session not confirmed");
    }

    setIsAdmin(true);
    setShowAdminPinModal(false);
    setAdminPinInput("");

    showNotification(
      "Admin mode enabled.",
      "success",
      "Admin Access"
    );

    return true;
  } catch {
    setIsAdmin(false);
    setAdminPinInput("");

    showNotification(
      "Incorrect PIN or authentication unavailable.",
      "error",
      "Access Denied"
    );

    return false;
  } finally {
    setAdminAuthBusy(false);
  }
};

const logoutAdministrator = async () => {
  try {
    const response = await fetch(`${API_BASE_URL}/admin-auth/logout`, {
      method: "POST",
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error("Administrator logout failed");
    }

    const data = await response.json();

    if (data.authenticated !== false) {
      throw new Error("Administrator logout not confirmed");
    }

    setIsAdmin(false);
    setAdminView("products");
    setShowAdminPinModal(false);
    setAdminPinInput("");

    showNotification(
      "Administrator logged out successfully.",
      "success",
      "Admin Logout"
    );
  } catch {
    showNotification(
      "Logout could not be confirmed. Please try again.",
      "error",
      "Logout Failed"
    );
  }
};

useEffect(() => {
  let active = true;

 const clearPreviousAdminSession = async () => {
  let logoutConfirmed = false;

  try {
    const response = await fetch(`${API_BASE_URL}/admin-auth/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("Admin logout request failed.");
    }

    const data = await response.json();

    if (data.authenticated !== false) {
      throw new Error("Admin logout was not confirmed.");
    }

    logoutConfirmed = true;
  } catch (error) {
    console.error("Admin session cleanup failed:", error);
  }

  if (active) {
    setIsAdmin(false);
    setShowAdminPinModal(false);
    setAdminPinInput("");
    setAdminSessionReady(logoutConfirmed);

    if (!logoutConfirmed) {
      showNotification(
        "Previous Admin session could not be cleared. Please refresh the page and try again.",
        "error",
        "Admin Security"
      );
    }
  }
};

  clearPreviousAdminSession();

  return () => {
    active = false;
  };
}, []);
const [adminView, setAdminView] = useState("products");
const [orderDashboardFilter, setOrderDashboardFilter] = useState("all");
const [orders, setOrders] = useState([]);
const [clearanceAdminBusy, setClearanceAdminBusy] = useState(false);

const changeClearanceOrderStatus = async (order, nextStatus) => {
  if (!isAdmin) {
    showNotification(
      "Administrator login required.",
      "warning",
      "Admin Access Required"
    );
    return;
  }

  const allowedStatuses = [
    "Paid",
    "Cancelled",
    "Ready for Collection",
    "Dispatched",
    "Closed",
  ];

  if (!allowedStatuses.includes(nextStatus)) {
    showNotification(
      "Invalid order status selected.",
      "warning",
      "Invalid Status"
    );
    return;
  }

  if (clearanceAdminBusy) return;

  setClearanceAdminBusy(true);

  try {
    const response = await axios.patch(
      `${API_BASE_URL}/clearance-orders/${order.id}/admin-status`,
      { orderStatus: nextStatus },
      { withCredentials: true }
    );

    if (
      response.data?.success !== true ||
      response.data?.order?.order_status !== nextStatus
    ) {
      throw new Error("The order status was not confirmed.");
    }

    await loadOrders();

    showNotification(
      `Order ${order.order_number} successfully updated to ${nextStatus}.`,
      "success",
      "Order Status Updated"
    );
  } catch (err) {
    showNotification(
      err.response?.data?.error ||
        err.message ||
        "Could not update order status.",
      "error",
      "Order Update Failed"
    );
  } finally {
    setClearanceAdminBusy(false);
  }
};

const [expandedOrderId, setExpandedOrderId] = useState(null);
const [showOrderConfirm, setShowOrderConfirm] = useState(false);
const [paymentMethod, setPaymentMethod] = useState("EFT / Proof of Payment");
const [cartToast, setCartToast] = useState("");
const [showEftConfirm, setShowEftConfirm] = useState(false);
const [showOrderSuccess, setShowOrderSuccess] = useState(false);
const [orderSuccessNumber, setOrderSuccessNumber] = useState("");
const [orderSuccessType, setOrderSuccessType] = useState("order");

const loadProductImages = async () => {
  try {
    const response = await axios.get(
      `${API_BASE_URL}/product-images`
    );

    const fixedImages = {};

      Object.entries(response.data || {}).forEach(([code, url]) => {
        fixedImages[code] = url.replace(
          "http://localhost:5000",
            API_BASE_URL
      );
    });
    setProductImages(fixedImages);
    
  } catch (err) {
    console.error("Failed to load product images:", err);
  }
};
const loadProductStock = async () => {
  try {
    const response = await axios.get(
      `${API_BASE_URL}/product-stock`
    );

    setProductStock(response.data || {});
  } catch (err) {
    console.error("Failed to load stock:", err);
  }
  try {
    const liveResponse = await axios.get(`${API_BASE_URL}/customer-stock-availability`);
    if (liveResponse.data?.success && Array.isArray(liveResponse.data.items)) {
      setMainStockAvailability(liveResponse.data.items);
    }
  } catch (err) {
    console.error("MAIN stock availability temporarily unavailable:", err);
    setMainStockAvailability(null);
  }
};

const loadProductPricing = async () => {
  try {
    const response = await axios.get(`${API_BASE_URL}/product-pricing`);
    setProductPricing(response.data || {});
    setPricingReady(true);
  } catch (err) {
    console.error("Failed to load pricing:", err);
  }
};
const getDashboardOrders = () => {
  return orders.filter((order) => {
    const status = normalizeOrderStatus(order.order_status);

    if (orderDashboardFilter === "all") {
      return status !== "Cancelled";
    }

    if (orderDashboardFilter === "pending") {
      return ["New Order", "Pending Stock Confirmation", "Awaiting Payment"].includes(status);
    }

    if (orderDashboardFilter === "paid") {
      return status === "Paid";
    }

    if (orderDashboardFilter === "collection") {
      return order.order_type === "Collection" && status !== "Cancelled";
    }

    if (orderDashboardFilter === "pudo") {
      return order.order_type === "Delivery" && status !== "Cancelled";
    }

    if (orderDashboardFilter === "cancelled") {
      return status === "Cancelled";
    }

    return status !== "Cancelled";
  });
};
const loadOrders = async () => {
  try {
    const response = await axios.get(`${API_BASE_URL}/orders`, { withCredentials: true });
    setOrders(response.data || []);
  } catch (err) {
    console.error("Failed to load orders:", err);
  }
};
useEffect(() => {
  loadProductImages();
  loadProductStock();
  loadProductPricing();
  loadOrders();
}, []);
useEffect(() => {
  if (typeof window.gtag !== "function") return;

  window.gtag("get", "G-988YSMN008", "client_id", (clientId) => {
    if (clientId) {
      localStorage.setItem("ga_client_id", clientId);
    }
  });
}, []);
useEffect(() => {
  // Payment return URLs are navigation signals, never payment evidence.
  // Keep pending markers until a future authenticated/status-checked recovery flow resolves them.
  // Fixture mode can review the notification, but must never read or change production storage.
  let reference = "";
  if (!ISOLATED_INTEGRATION) {
    try { reference = localStorage.getItem("tsm-pending-order-reference") || ""; } catch {}
  }
  const notice = paymentReturnNotice(window.location.pathname, reference, ISOLATED_INTEGRATION);
  if (!notice) return;
  setShowShop(true);
  showNotification(notice.message, notice.type, notice.title);
  window.history.replaceState({}, "", "/");
}, []);

const generatePayFastLinkForOrder = async (order) => {
  try {
    const response = await fetch(
      `${API_BASE_URL}/orders/${order.id}/create-payment-link`,
      {
        method: "POST",
      }
    );

    const data = await response.json();

    if (!data.success || !data.paymentUrl) {
      showNotification(
  "Failed to generate the PayFast payment link. Please try again.",
  "error",
  "Payment Link Error"
);
      return;
    }

    const message = `Hi ${order.customer_name}

Your order has been approved and is awaiting payment.

Order Number: ${data.orderNumber}

Total Amount Payable: R${Number(data.totalAmount).toFixed(2)}

Please complete secure online payment using the link below:

${data.paymentUrl}

Once payment is received we will prepare your order.

Questions or assistance?

WhatsApp: 068 759 7884
Email: info@thesnackmerchant.co.za
Website: www.thesnackmerchant.co.za

The Snack Merchant 🌰`;

    await navigator.clipboard.writeText(message);

    showNotification(
  "PayFast payment message copied successfully.",
  "success",
  "Message Copied"
);
  } catch (error) {
    console.error("Generate PayFast link error:", error);
    showNotification(
  "Failed to generate PayFast payment link. Please try again.",
  "error",
  "Payment Link Error"
);
  }
};
const supplierWholesalePrices = {
  "CNL01-100g": 22.5,
  "CNL01-1kg": 185,
  "CNL01-250g": 51,
  "CNL01-500g": 92.5,
  "CNL01-50g": 13,
  "CNL02-100g": 32,
  "CNL02-1kg": 270,
  "CNL02-250g": 72,
  "CNL02-500g": 135,
  "CNL02-50g": 18.5,
  "CNL03-100g": 32,
  "CNL03-1kg": 270,
  "CNL03-250g": 72,
  "CNL03-500g": 135,
  "CNL03-50g": 18.5,
  "CNL04-100g": 32,
  "CNL04-1kg": 270,
  "CNL04-250g": 72,
  "CNL04-500g": 135,
  "CNL04-50g": 18.5,
  "CNL05-100g": 22,
  "CNL05-1kg": 180,
  "CNL05-250g": 48,
  "CNL05-500g": 90,
  "CNL05-50g": 12.5,
  "CNL06-100g": 33.5,
  "CNL06-1kg": 305,
  "CNL06-250g": 80,
  "CNL06-500g": 152.5,
  "CNL06-50g": 18,
  "CNL07-100g": 18,
  "CNL07-1kg": 153,
  "CNL07-250g": 41,
  "CNL07-500g": 76.5,
  "CNL07-50g": 9,
  "CNL08-100g": 24,
  "CNL08-1kg": 190,
  "CNL08-250g": 52.5,
  "CNL08-500g": 95,
  "CNL08-50g": 12.5,
  "CNL09-100g": 24,
  "CNL09-1kg": 190,
  "CNL09-250g": 52.5,
  "CNL09-500g": 95,
  "CNL09-50g": 12.5,
  "CNL10-100g": 24,
  "CNL10-1kg": 190,
  "CNL10-250g": 52.5,
  "CNL10-500g": 95,
  "CNL10-50g": 12.5,
  "CNL11-100g": 24,
  "CNL11-1kg": 190,
  "CNL11-250g": 52.5,
  "CNL11-500g": 95,
  "CNL11-50g": 12.5,
  "CNL12-100g": 10,
  "CNL12-1kg": 65,
  "CNL12-250g": 20,
  "CNL12-500g": 32.5,
  "CNL12-50g": 6,
  "CNL13-100g": 40,
  "CNL13-1kg": 360,
  "CNL13-250g": 95,
  "CNL13-500g": 180,
  "CNL13-50g": 23,
  "CNL14-100g": 55,
  "CNL14-1kg": 495,
  "CNL14-250g": 124,
  "CNL14-500g": 247.5,
  "CNL14-50g": 32,
  "CNL15-100g": 18,
  "CNL15-1kg": 160,
  "CNL15-250g": 44,
  "CNL15-500g": 80,
  "CNL15-50g": 9,
  "CNL16-100g": 18,
  "CNL16-1kg": 160,
  "CNL16-250g": 44,
  "CNL16-500g": 80,
  "CNL16-50g": 9,
  "CNL17-100g": 19.5,
  "CNL17-1kg": 170,
  "CNL17-250g": 45.5,
  "CNL17-500g": 85,
  "CNL17-50g": 10,
  "CNL18-100g": 22,
  "CNL18-1kg": 180,
  "CNL18-250g": 48,
  "CNL18-500g": 90,
  "CNL18-50g": 12.5,
  "CNL19-100g": 19.5,
  "CNL19-1kg": 170,
  "CNL19-250g": 45.5,
  "CNL19-500g": 85,
  "CNL19-50g": 10,
  "CNL20-100g": 26,
  "CNL20-1kg": 210,
  "CNL20-250g": 58,
  "CNL20-500g": 105,
  "CNL20-50g": 15,
  "CNL21-100g": 26,
  "CNL21-1kg": 210,
  "CNL21-250g": 58,
  "CNL21-500g": 105,
  "CNL21-50g": 15,
  "CNL22-100g": 25,
  "CNL22-1kg": 200,
  "CNL22-250g": 55,
  "CNL22-500g": 100,
  "CNL22-50g": 13.5,
  "CNL23-100g": 25.5,
  "CNL23-1kg": 205,
  "CNL23-250g": 56,
  "CNL23-500g": 102.5,
  "CNL23-50g": 15,
  "CNL24-100g": 10,
  "CNL24-1kg": 72,
  "CNL24-250g": 25,
  "CNL24-500g": 37.5,
  "CNL24-50g": 6.5,
  "CNL25-100g": 10,
  "CNL25-1kg": 72,
  "CNL25-250g": 25,
  "CNL25-500g": 37.5,
  "CNL25-50g": 6.5,
  "CNL26-100g": 9,
  "CNL26-1kg": 60,
  "CNL26-250g": 17.5,
  "CNL26-500g": 32.5,
  "CNL26-50g": 6,
  "CNL27-100g": 10,
  "CNL27-1kg": 72,
  "CNL27-250g": 25,
  "CNL27-500g": 37.5,
  "CNL27-50g": 6.5,
  "CNL28-100g": 22,
  "CNL28-1kg": 180,
  "CNL28-250g": 48,
  "CNL28-500g": 90,
  "CNL28-50g": 12.5,
  "CNL29-100g": 19.5,
  "CNL29-1kg": 170,
  "CNL29-250g": 45.5,
  "CNL29-500g": 85,
  "CNL29-50g": 10,
  "CNL30-100g": 55,
  "CNL30-1kg": 495,
  "CNL30-250g": 124,
  "CNL30-500g": 247.5,
  "CNL30-50g": 32,
  "CNL31-100g": 43,
  "CNL31-1kg": 380,
  "CNL31-250g": 101,
  "CNL31-500g": 190,
  "CNL31-50g": 24,
  "CNL32-100g": 100,
  "CNL32-1kg": 950,
  "CNL32-250g": 285,
  "CNL32-500g": 500,
  "CNL32-50g": 55,
  "CNL33-100g": 25,
  "CNL33-1kg": 200,
  "CNL33-250g": 55,
  "CNL33-500g": 100,
  "CNL33-50g": 13.5,
  "CNL34-100g": 23.5,
  "CNL34-1kg": 220,
  "CNL34-250g": 57,
  "CNL34-500g": 110,
  "CNL34-50g": 16,
  "CNL35-100g": 25,
  "CNL35-1kg": 225,
  "CNL35-250g": 59,
  "CNL35-500g": 112.5,
  "CNL35-50g": 17,
  "CNL36-100g": 26,
  "CNL36-1kg": 195,
  "CNL36-250g": 54,
  "CNL36-500g": 97.5,
  "CNL36-50g": 13.5,
  "CNL37-100g": 12,
  "CNL37-1kg": 80,
  "CNL37-250g": 25,
  "CNL37-500g": 40,
  "CNL37-50g": 8,
  "CNL38-100g": 25,
  "CNL38-1kg": 245,
  "CNL38-250g": 62,
  "CNL38-500g": 122.5,
  "CNL38-50g": 15,
  "CNL39-100g": 22,
  "CNL39-1kg": 180,
  "CNL39-250g": 48,
  "CNL39-500g": 90,
  "CNL39-50g": 12.5,
  "CNL40-100g": 28,
  "CNL40-1kg": 255,
  "CNL40-250g": 65,
  "CNL40-500g": 127.5,
  "CNL40-50g": 17,
  "CNL41-100g": 12,
  "CNL41-1kg": 80,
  "CNL41-250g": 25,
  "CNL41-500g": 40,
  "CNL41-50g": 8,
  "CNL42-100g": 25,
  "CNL42-1kg": 225,
  "CNL42-250g": 59,
  "CNL42-500g": 112.5,
  "CNL42-50g": 17,
  "CNL43-100g": 25,
  "CNL43-1kg": 245,
  "CNL43-250g": 62,
  "CNL43-500g": 122.5,
  "CNL43-50g": 15,
  "CNL44-100g": 28.5,
  "CNL44-1kg": 235,
  "CNL44-250g": 64,
  "CNL44-500g": 117.5,
  "CNL44-50g": 16.5,
  "CNL45-100g": 12,
  "CNL45-1kg": 80,
  "CNL45-250g": 25,
  "CNL45-500g": 40,
  "CNL45-50g": 8,
  "CNL46-100g": 23.5,
  "CNL46-1kg": 220,
  "CNL46-250g": 57,
  "CNL46-500g": 110,
  "CNL46-50g": 16,
  "CNL47-100g": 25,
  "CNL47-1kg": 225,
  "CNL47-250g": 59,
  "CNL47-500g": 112.5,
  "CNL47-50g": 17,
  "CNL48-100g": 28.5,
  "CNL48-1kg": 235,
  "CNL48-250g": 64,
  "CNL48-500g": 117.5,
  "CNL48-50g": 16.5,
  "CNL49-100g": 15,
  "CNL49-1kg": 90,
  "CNL49-250g": 28,
  "CNL49-500g": 45,
  "CNL49-50g": 8.5,
  "CNL50-100g": 15,
  "CNL50-1kg": 130,
  "CNL50-250g": 36,
  "CNL50-500g": 65,
  "CNL50-50g": 7.5,
  "CNL51-100g": 26,
  "CNL51-1kg": 195,
  "CNL51-250g": 54,
  "CNL51-500g": 97.5,
  "CNL51-50g": 13.5,
  "CNL52-100g": 26,
  "CNL52-1kg": 195,
  "CNL52-250g": 54,
  "CNL52-500g": 97.5,
  "CNL52-50g": 13.5,
  "CNL53-100g": 26,
  "CNL53-1kg": 195,
  "CNL53-250g": 54,
  "CNL53-500g": 97.5,
  "CNL53-50g": 13.5,
  "CNL54-100g": 37,
  "CNL54-1kg": 320,
  "CNL54-250g": 85,
  "CNL54-500g": 160,
  "CNL54-50g": 21,
  "CNL55-100g": 20,
  "CNL55-1kg": 175,
  "CNL55-250g": 45,
  "CNL55-500g": 87.5,
  "CNL55-50g": 11.5,
  "CNL56-100g": 15,
  "CNL56-1kg": 130,
  "CNL56-250g": 36,
  "CNL56-500g": 65,
  "CNL56-50g": 7.5,
  "CNL57-100g": 19.5,
  "CNL57-1kg": 170,
  "CNL57-250g": 45.5,
  "CNL57-500g": 85,
  "CNL57-50g": 10,
  "CNL58-100g": 40,
  "CNL58-1kg": 330,
  "CNL58-250g": 88,
  "CNL58-500g": 165,
  "CNL58-50g": 21.5,
  "CNL59-100g": 25,
  "CNL59-1kg": 245,
  "CNL59-250g": 62,
  "CNL59-500g": 122.5,
  "CNL59-50g": 15,
  "CNL60-100g": 33.5,
  "CNL60-1kg": 305,
  "CNL60-250g": 80,
  "CNL60-500g": 152.5,
  "CNL60-50g": 18,
  "CNL61-100g": 15,
  "CNL61-1kg": 140,
  "CNL61-250g": 38.5,
  "CNL61-500g": 70,
  "CNL61-50g": 8,
  "CNL62-100g": 18,
  "CNL62-1kg": 155,
  "CNL62-250g": 40,
  "CNL62-500g": 77.5,
  "CNL62-50g": 11,
  "CNL63-100g": 18,
  "CNL63-1kg": 155,
  "CNL63-250g": 40,
  "CNL63-500g": 77.5,
  "CNL63-50g": 11,
  "CNL64-100g": 25,
  "CNL64-1kg": 225,
  "CNL64-250g": 59,
  "CNL64-500g": 112.5,
  "CNL64-50g": 17,
  "CNL65-100g": 24,
  "CNL65-1kg": 205,
  "CNL65-250g": 56,
  "CNL65-500g": 102.5,
  "CNL65-50g": 15,
  "CNL66-100g": 16.5,
  "CNL66-1kg": 125,
  "CNL66-250g": 35,
  "CNL66-500g": 62.5,
  "CNL66-50g": 8.5,
  "CNL67-100g": 43.5,
  "CNL67-1kg": 335,
  "CNL67-250g": 90,
  "CNL67-500g": 167.5,
  "CNL67-50g": 26.5,
  "CNL68-100g": 12.5,
  "CNL68-1kg": 105,
  "CNL68-250g": 30,
  "CNL68-500g": 52.5,
  "CNL68-50g": 6.5,
  "CNL69-25 Mix Pack": 150,
  "CNL69-5 Mix Pack": 30,
  "CNL70-100g": 16,
  "CNL70-1kg": 135,
  "CNL70-250g": 37,
  "CNL70-500g": 67.5,
  "CNL70-50g": 8.5,
  "CNL71-100g": 12,
  "CNL71-1kg": 95,
  "CNL71-250g": 27,
  "CNL71-500g": 47.5,
  "CNL71-50g": 6.5,
  "CNL72-100g": 12,
  "CNL72-1kg": 95,
  "CNL72-250g": 27,
  "CNL72-500g": 47.5,
  "CNL72-50g": 6.5,
  "CNL73-1kg": 55,
  "CNL73-500g": 27.5,
  "CNL74-100g": 18,
  "CNL74-1kg": 155,
  "CNL74-250g": 40,
  "CNL74-500g": 77.5,
  "CNL74-50g": 11,
  "CNL75-100g": 13,
  "CNL75-1kg": 110,
  "CNL75-250g": 32,
  "CNL75-500g": 55,
  "CNL75-50g": 7,
  "CNL76-100g": 14,
  "CNL76-1kg": 100,
  "CNL76-250g": 28.5,
  "CNL76-500g": 50,
  "CNL76-50g": 7,
  "CNL77-100g": 14,
  "CNL77-1kg": 100,
  "CNL77-250g": 28.5,
  "CNL77-500g": 50,
  "CNL77-50g": 7,
  "CNL78-100g": 13,
  "CNL78-1kg": 110,
  "CNL78-250g": 32,
  "CNL78-500g": 55,
  "CNL78-50g": 7,
  "CNL79-100g": 26,
  "CNL79-1kg": 195,
  "CNL79-250g": 54,
  "CNL79-500g": 97.5,
  "CNL79-50g": 13.5,
  "CNL80-100g": 18,
  "CNL80-1kg": 150,
  "CNL80-250g": 40,
  "CNL80-500g": 75,
  "CNL80-50g": 9,
  "CNL81-100g": 18,
  "CNL81-1kg": 150,
  "CNL81-250g": 40,
  "CNL81-500g": 75,
  "CNL81-50g": 9,
  "CNL82-100g": 18,
  "CNL82-1kg": 150,
  "CNL82-250g": 40,
  "CNL82-500g": 75,
  "CNL82-50g": 9,
  "CNL83-100g": 18,
  "CNL83-1kg": 150,
  "CNL83-250g": 40,
  "CNL83-500g": 75,
  "CNL83-50g": 9,
  "CNL84-100g": 18,
  "CNL84-1kg": 150,
  "CNL84-250g": 40,
  "CNL84-500g": 75,
  "CNL84-50g": 9,
  "CNL85-100g": 18,
  "CNL85-1kg": 150,
  "CNL85-250g": 40,
  "CNL85-500g": 75,
  "CNL85-50g": 9,
  "CNL86-100g": 18,
  "CNL86-1kg": 150,
  "CNL86-250g": 40,
  "CNL86-500g": 75,
  "CNL86-50g": 9,
  "CNL87-100g": 18,
  "CNL87-1kg": 150,
  "CNL87-250g": 40,
  "CNL87-500g": 75,
  "CNL87-50g": 9,
  "CNL88-100g": 18,
  "CNL88-1kg": 150,
  "CNL88-250g": 40,
  "CNL88-500g": 75,
  "CNL88-50g": 9,
  "CNL89-100g": 18,
  "CNL89-1kg": 150,
  "CNL89-250g": 40,
  "CNL89-500g": 75,
  "CNL89-50g": 9,
  "CNL90-100g": 18,
  "CNL90-1kg": 150,
  "CNL90-250g": 40,
  "CNL90-500g": 75,
  "CNL90-50g": 9,
  "CNL91-100g": 20,
  "CNL91-1kg": 165,
  "CNL91-250g": 45,
  "CNL91-500g": 82.5,
  "CNL91-50g": 11,
  "CNL92-100g": 11.5,
  "CNL92-1kg": 76.5,
  "CNL92-250g": 22.5,
  "CNL92-500g": 40.5,
  "CNL92-50g": 6,
  "CNL93-100g": 15,
  "CNL93-1kg": 121,
  "CNL93-250g": 34.5,
  "CNL93-500g": 60.5,
  "CNL93-50g": 7.5,
  "CNL94-100g": 20,
  "CNL94-1kg": 175,
  "CNL94-250g": 45,
  "CNL94-500g": 87.5,
  "CNL94-50g": 11.5,
  "CNL96-100g": 14,
  "CNL96-1kg": 115,
  "CNL96-250g": 32,
  "CNL96-500g": 57.5,
  "CNL96-50g": 7.5,
  "CNL97-100g": 15,
  "CNL97-1kg": 140,
  "CNL97-250g": 38.5,
  "CNL97-500g": 70,
  "CNL97-50g": 8,
  "CNL98-100g": 11.5,
  "CNL98-1kg": 76.5,
  "CNL98-250g": 22.5,
  "CNL98-500g": 40.5,
  "CNL98-50g": 6,
  "CNL99-100g": 17.5,
  "CNL99-1kg": 145,
  "CNL99-250g": 42,
  "CNL99-500g": 72.5,
  "CNL99-50g": 8.5,
  "CNL100-100g": 17.5,
  "CNL100-1kg": 145,
  "CNL100-250g": 42,
  "CNL100-500g": 72.5,
  "CNL100-50g": 8.5,
  "CNL101-100g": 17.5,
  "CNL101-1kg": 145,
  "CNL101-250g": 42,
  "CNL101-500g": 72.5,
  "CNL101-50g": 8.5,
  "CNL102-100g": 26,
  "CNL102-1kg": 195,
  "CNL102-250g": 54,
  "CNL102-500g": 97.5,
  "CNL102-50g": 13.5,
  "CNL103-100g": 17.5,
  "CNL103-1kg": 145,
  "CNL103-250g": 42,
  "CNL103-500g": 72.5,
  "CNL103-50g": 8.5,
  "CNL104-100g": 17.5,
  "CNL104-1kg": 145,
  "CNL104-250g": 42,
  "CNL104-500g": 72.5,
  "CNL104-50g": 8.5,
  "CNL105-100g": 25,
  "CNL105-1kg": 240,
  "CNL105-250g": 62.5,
  "CNL105-500g": 120,
  "CNL105-50g": 13,
  "CNL106-100g": 25,
  "CNL106-1kg": 240,
  "CNL106-250g": 62.5,
  "CNL106-500g": 120,
  "CNL106-50g": 13,
  "CNL107-100g": 25,
  "CNL107-1kg": 240,
  "CNL107-250g": 62.5,
  "CNL107-500g": 120,
  "CNL107-50g": 13,
  "CNL108-100g": 24.5,
  "CNL108-1kg": 212,
  "CNL108-250g": 55,
  "CNL108-500g": 106,
  "CNL108-50g": 14.5,
  "CNL109-100g": 14,
  "CNL109-1kg": 100,
  "CNL109-250g": 28.5,
  "CNL109-500g": 50,
  "CNL109-50g": 7,
  "CNL110-1kg": 66,
  "CNL110-500g": 40,
  "CNL111-500g": 75,
  "CNL112-1.4kg": 200,
  "CNL113-500g": 85,
  "CNL114-450g": 85,
  "CNL115-1kg": 180,
  "CNL115-300g": 58.5,
  "CNL115-500g": 90,
  "CNL116-Pack": 30,
  "CNL117-Pack": 30,
  "CNL118-Pack": 30,
  "CNL119-1kg": 160,
  "CNL119-250g": 40,
  "CNL120-1kg": 160,
  "CNL120-250g": 40,
  "CNL121-1kg": 160,
  "CNL121-250g": 40,
  "CNL122-Pack": 60,
  "CNL123-Pack": 50,
  "CNL124-Pack": 125,
  "CNL125-Pack": 115,
  "CNL126-Pack": 70,
  "CNL127-Pack": 70,
  "CNL128-Pack": 95,
  "CNL129-50g": 20,
  "CNL129-70g": 20,
};
// === CUSTOMER PRODUCT FLAVOUR / FORM OPTIONS ===
// Product codes remain unchanged.
// Flavour/form selection will be linked to individual stock variants.

const CUSTOMER_PRODUCT_OPTIONS = {
  CNL02: {
    label: "Choose Form(s)",
    options: ["Flakes", "Ground", "Slivered"],
  },
  CNL03: {
    label: "Choose Form(s)",
    options: ["Sprinkles", "Nibs"],
  },
  CNL08: {
    label: "Choose Flavour(s)",
    options: ["Raw", "Salted", "Peri-Peri"],
  },
  CNL24: {
    label: "Choose Flavour(s)",
    options: ["Raw", "Salted", "Peri-Peri"],
  },
  CNL25: {
    label: "Choose Flavour(s)",
    options: ["BBQ", "Tomato Chilli"],
  },
  CNL26: {
    label: "Choose Flavour(s)",
    options: ["Salted", "Peri-Peri"],
  },
  CNL116: {
    label: "Choose Flavour(s)",
    options: ["Plain", "Spring Onion"],
  },
  CNL117: {
    label: "Choose Flavour(s)",
    options: ["Plain", "Hot"],
  },
};
// === PRODUCT OPTIONS BLOCK ===
// Replace your current productOptions useMemo block with this:
 const roundUpToNearestFive = (value) => {
  return Math.ceil(value / 5) * 5;
};

const calculateSellingPrice = (wholesalePrice) => {
  const wholesale = Number(wholesalePrice || 0);

  // Ensures MINIMUM 35% margin
  // Formula: selling = wholesale / 0.65
  const rawSellingPrice = wholesale / 0.65;

  return roundUpToNearestFive(rawSellingPrice);
};

const getPricingKey = (code, size) => {
  return `${code}-${size}`;
};
const productOptions = useMemo(() => {
  return catalog.flatMap((product) => {
    const optionConfig = CUSTOMER_PRODUCT_OPTIONS[product.code];
    const options = optionConfig?.options ?? [null];

    return options.flatMap((option) =>
      product.variants.map((variant) => {
        const pricingKey = getPricingKey(product.code, variant.size);

        const wholesalePrice =
          productPricing[pricingKey] ??
          supplierWholesalePrices[pricingKey] ??
          Number(variant.price || 0);

        const stockStatus =
          customerMainStockStatus(product.code, option, variant.size) ??
          productStock[pricingKey] ??
          productStock[product.code] ??
          "In Stock";

        const optionSuffix = option
          ? `-${option.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
          : "";

        return {
          id: `${product.code}${optionSuffix}-${variant.size}`,
          code: product.code,
          name: product.name,
          category: product.category,
          desc: product.desc,
          size: variant.size,
          option: option,
          optionLabel: optionConfig?.label ?? null,
          wholesalePrice,
          price: calculateSellingPrice(wholesalePrice),
          stockStatus,
        };
      })
    );
  });
}, [productPricing, productStock, mainStockAvailability]);

function makeCustomerCartLine(product) {
    const displayName = product.option
  ? `${product.name.split(" / ")[0].replace(
      new RegExp(`\\s+${CUSTOMER_PRODUCT_OPTIONS[product.code]?.options[0]}$`, "i"),
      ""
    )} — ${product.option}`
  : product.name;

const cartProduct = {
  ...product,
  name: displayName,
};
return cartProduct;
}
  // Persist variant identifiers, quantity and reviewed price only; never customer details.
  useEffect(() => {
    if (!pricingReady || hydratedBasket.current) return;
    hydratedBasket.current = true;
    try {
      const result = recoverCart(localStorage.getItem(basketKey), productOptions, makeCustomerCartLine);
      basketTimestamp.current = result.updatedAt || Date.now();
      setCart(result.lines);
      setBasketNotice(result.message);
    } catch { setBasketNotice("Saved basket could not be restored."); }
    setBasketReady(true);
  }, [pricingReady, productOptions, basketKey]);
  useEffect(() => {
    if (!basketReady || (RECOVERY_ENABLED && staleCheckout)) return;
    const persist=()=>{if(cart.length)localStorage.setItem(basketKey,saveBasket(cart,basketTimestamp.current || Date.now()));else localStorage.removeItem(basketKey);};
    if(!RECOVERY_ENABLED){try{persist();}catch{}return;}
    let cancelled=false;const expected=recoverySnapshot.current;
    if(!navigator.locks?.request){setStaleCheckout(true);return;}
    navigator.locks.request(recoveryStorageKey+'-exclusive',{mode:'exclusive'},()=>{
      if(cancelled)return;
      assertRecoverySnapshot(localStorage,recoveryStorageKey,expected);persist();
    }).catch(()=>{if(!cancelled)setStaleCheckout(true);});
    return ()=>{cancelled=true;};
  }, [cart,basketReady,basketKey,staleCheckout]);
  useEffect(() => {
    if (!basketReady) return;
    setCart(old => {
      const next = reconcileCart(old,productOptions,makeCustomerCartLine);
      return JSON.stringify(old) === JSON.stringify(next) ? old : next;
    });
  }, [productOptions,basketReady]);
  const changeCustomerQuantity = (id,qty) => {
    if (submissionLock.current || (RECOVERY_ENABLED && (staleCheckout || recoveryState.active)) || !Number.isInteger(qty) || qty<0 || qty>999) return;
    basketTimestamp.current=Date.now();
    setCart(old=>old.map(l=>l.id===id?{...l,qty}:l).filter(l=>l.qty>0));
    // Removing the final packet abandons this unsubmitted checkout.
    if (qty === 0 && cart.length === 1 && cart[0].id === id) resetCheckoutForm();
  };
  const clearSavedCustomerBasket = () => {
    try { localStorage.removeItem(basketKey); } catch {}
    setCart([]);
    setBasketNotice("");
  };
  const filteredProducts = useMemo(() => {
  return productOptions.filter((item) => {
   const customerCategory = getCustomerCategory(item);

const matchesCategory =
  activeCategory === "All" || customerCategory === activeCategory;

    const stockStatus = item.stockStatus || productStock[item.code] || "In Stock";

    const matchesStock =
      activeStock === "All Stock" || stockStatus === activeStock;

   const searchText =
  `${item.code} ${item.name} ${item.option || ""} ${item.size} ${item.category} ${getCustomerCategory(item)}`.toLowerCase();

    const matchesSearch = searchText.includes(search.toLowerCase());

    return matchesCategory && matchesStock && matchesSearch;
  });
}, [activeCategory, activeStock, productOptions, productStock, search]);

const groupedProducts = useMemo(() => {
  const groups = {};

  filteredProducts.forEach((item) => {
    const key = item.code;

    if (!groups[key]) {
      groups[key] = {
        code: item.code,
        name: item.name,
        category: item.category,
        desc: item.desc,
        image: productImages[item.code],
        variants: [],
      };
    }

    groups[key].variants.push(item);
  });

  return Object.values(groups);
}, [filteredProducts, productImages]);
const cancelCurrentOrder = () => {
  if (RECOVERY_ENABLED && (submissionLock.current || staleCheckout || recoveryState.active)) { showNotification("Check the previous submitted order before clearing its basket.","warning","Order recovery"); return; }
  if(RECOVERY_ENABLED){setCart([]);setBasketNotice("");}else clearSavedCustomerBasket();

  setCustomer({
    name: "",
    phone: "",
    email: "",
    orderType: "",
    address: "",
    notes: "",
  });

  setPaymentMethod("EFT / Proof of Payment");
  setShowOrderConfirm(false);
  setShowEftConfirm(false);
  setPendingWhatsappUrl("");
  setShowOrderSuccess(false);
  setCartToast("Order cancelled. Your cart has been cleared.");

  setTimeout(() => {
    setCartToast("");
  }, 2500);

  window.location.hash = "#products";
};
  const addToCart = (product, quantity = 1) => {
    const qty = Number(quantity);
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 999) return;
    const cartProduct = makeCustomerCartLine(product);
    const displayName = cartProduct.name;
    basketTimestamp.current = Date.now();
    setCart(current => current.some(item => item.id === cartProduct.id)
      ? current.map(item => item.id === cartProduct.id ? { ...item, qty: Math.min(999,item.qty + qty) } : item)
      : [...current, { ...cartProduct, qty }]);

    const availableOnOrder =
    !product.isNovemberSpecial &&
    product.stockStatus === "Available on Order";

  setCartToast(
    availableOnOrder
      ? `${displayName} ${product.size} added to cart. Available on Order — estimated lead time 2–3 working days.`
      : `${displayName} ${product.size} added to cart`
  );

  setTimeout(() => {
    setCartToast("");
  }, 3000);
};
const cartItemCount = cart.reduce((total, item) => total + item.qty, 0);
const getItemWeightKg = (item) => {
  const sizeText = String(item.size || "").toLowerCase();

  if (sizeText.includes("kg")) {
    return parseFloat(sizeText.replace("kg", "").trim()) || 0;
  }

  if (sizeText.includes("g")) {
    return (parseFloat(sizeText.replace("g", "").trim()) || 0) / 1000;
  }

  return 0;
};
const cartWeightKg = cart.reduce(
  (total, item) => total + getItemWeightKg(item) * item.qty,
  0
);

const customerDeliveryQuote = deliveryQuote(cart, customer.orderType);
const deliveryFee = customer.orderType === "Delivery" ? customerDeliveryQuote.fee : 0;

const normalizeOrderStatus = (status) => {
  if (!status || status === "New") return "New Order";
  if (status === "Preparing") return "Paid";
  if (status === "Ready") return "Ready for Collection";
  if (status === "Dispatched") return "Dispatched";
  if (status === "Collected") return "Closed";
  if (status === "Delivered") return "Closed";
  if (status === "Pending Stock Confirmation")
    return "Pending Stock Confirmation";
  if (status === "Collection Approved") return "Collection Approved";
  if (status === "Converted to PUDO Delivery")
    return "Converted to PUDO Delivery";
  if (status === "Awaiting Payment") return "Awaiting Payment";
  return status;
};

const buildCustomerConfirmationMessage = (order) => {
  const orderStatus = normalizeOrderStatus(order.order_status);
  const isDelivery = order.order_type === "Delivery";
  const isCollection = order.order_type === "Collection";
  const paymentMethodLabel = order.payment_method || "-";

  const orderTotal = Number(order.total_amount || 0);
  const savedDeliveryFee = Number(order.delivery_fee || 0);

  // If a Collection order is converted to PUDO but no delivery fee has been saved yet,
  // show the minimum PUDO fee so the customer understands the revised payable amount.
  const convertedPudoFee =
    savedDeliveryFee > 0 ? savedDeliveryFee : DELIVERY_TIERS[0]?.fee || 69;

  const convertedPudoTotal =
    orderStatus === "Converted to PUDO Delivery" && isCollection
      ? orderTotal + convertedPudoFee
      : orderTotal;

  const orderTypeLabel = isCollection
    ? "Centurion Collection Request"
    : "PUDO Locker Delivery";

  const formatMoney = (value) => Number(value || 0).toFixed(2);

  const orderSummary = `Order Number: ${order.order_number}
Order Total: R${formatMoney(orderTotal)}
Order Type: ${orderTypeLabel}
`;

  const deliveryDetails = isDelivery
    ? `

Delivery Method: ${DELIVERY_METHOD}
Delivery Fee: R${formatMoney(savedDeliveryFee)}
Delivery Address: ${order.delivery_address || "Not provided"}`
    : "";

  const eftDetails = `Bank: ${EFT_BANK}
  Account Name: ${EFT_ACCOUNT_NAME}
  Account Number: ${EFT_ACCOUNT_NUMBER}
  Branch Code: ${EFT_BRANCH_CODE}
  Reference / Payment Reference: ${order.order_number}`;

  let message = `Hi ${order.customer_name},

`;

  if (orderStatus === "New Order") {
    if (isCollection) {
      message += `Thank you for your Collection Request with The Snack Merchant 🙌

We have received your request and are checking local Centurion stock availability.

${orderSummary}

No payment is required yet.

Next step: We will confirm local stock availability and then send payment instructions if approved.`;
    } else if (paymentMethodLabel === "EFT / Proof of Payment") {
      message += `Thank you for your order with The Snack Merchant 🙌

We have received your order and it is now awaiting EFT payment.

${orderSummary}
${deliveryDetails}

Please complete payment using the banking details below:

${eftDetails}

Once paid, please send proof of payment on WhatsApp so we can confirm and prepare your order.`;
    } else {
      message += `Thank you for your order with The Snack Merchant 🙌

We have received your order and will process it shortly.

${orderSummary}
${deliveryDetails}`;
    }
  }

  if (orderStatus === "Pending Stock Confirmation") {
    message += `Thank you for your Collection Request with The Snack Merchant 🙌

We are currently checking local Centurion stock availability.

${orderSummary}

No payment is required yet.

Next step: We will confirm whether collection stock is available. If approved, we will send payment instructions.`;
  }

 if (orderStatus === "Collection Approved") {
  message += `Good news – your collection request has been approved ✅

Your items are available locally for Centurion collection.

${orderSummary}

Total Amount Payable:
R${formatMoney(orderTotal)}

Please choose your preferred payment option:

OPTION 1 – EFT PAYMENT

${eftDetails}

Once paid, please send proof of payment on WhatsApp so we can confirm your collection details.

OPTION 2 – SECURE ONLINE PAYMENT

If you prefer to pay online, reply PAYFAST and we will send you a secure PayFast payment link.

Payment must be completed before collection.`;
}

  if (orderStatus === "Converted to PUDO Delivery") {
    message += `Your collection request has been reviewed.

Unfortunately, local Centurion stock is not currently available for one or more of the requested items. To fulfil your order, it now needs to be converted to a PUDO Locker Delivery order.

As a result, additional PUDO delivery charges will apply.

${orderSummary}

Additional PUDO Delivery Fee:
R${formatMoney(convertedPudoFee)}

Revised Total Payable Including PUDO Delivery:
R${formatMoney(convertedPudoTotal)}

Next step:
Please confirm via WhatsApp on 068 759 7884 whether you would like us to proceed with the PUDO Locker Delivery order.

Please also send your preferred PUDO locker / delivery address so we can finalise the delivery arrangement.

Once we receive your confirmation and delivery details, we will update your order and send payment instructions.

You will be able to choose either:

• EFT payment
• Secure PayFast online payment

Payment is required before dispatch.

If you do not wish to proceed, please let us know and we will cancel the order.

If we do not receive confirmation within 3 business days, the order will be cancelled and any reserved stock will be released.`;
  }

if (orderStatus === "Awaiting Payment") {
  message += `Your order is approved and awaiting payment.

${orderSummary}
${deliveryDetails}

Total Amount Payable:
R${formatMoney(orderTotal)}

Please choose your preferred payment option:

OPTION 1 – EFT PAYMENT

${eftDetails}

Once paid, please send proof of payment on WhatsApp so we can confirm and prepare your order.

OPTION 2 – SECURE ONLINE PAYMENT

If you prefer to pay online, reply PAYFAST and we will send you a secure PayFast payment link.

Payment must be completed before ${isDelivery ? "dispatch" : "collection"}.`;
}  

  if (orderStatus === "Paid") {
    message += `Payment received ✅

Thank you. Your payment has been confirmed and your order is now being prepared.

${orderSummary}
${deliveryDetails}`;

    if (isCollection) {
      message += `

Next step: We will let you know as soon as your order is ready for collection.`;
    }

    if (isDelivery) {
      message += `

Next step: We will prepare your order for PUDO delivery and send the waybill / PIN details once dispatched.`;
    }
  }

  if (orderStatus === "Ready for Collection") {
  message += `${orderSummary}

Good news — your order is ready for collection ✅

Please collect your order at the agreed collection point.

Once collected, we will close the order.

Thank you for supporting The Snack Merchant.`;
}

if (orderStatus === "Dispatched") {
  message += `${orderSummary}
${deliveryDetails}

Good news — your order has been dispatched via PUDO Locker Delivery ✅

Your PUDO tracking details will be sent to you separately via WhatsApp once your parcel has been processed by PUDO.

Waybill Number: To be provided
PUDO PIN: To be provided

Please keep the PIN safe. You will need it to collect your parcel from your selected PUDO locker or kiosk.

Thank you for supporting The Snack Merchant.`;
}

  if (orderStatus === "Closed") {
  message += `${orderSummary}

Your order has been completed ✅

Thank you for supporting The Snack Merchant 🌰`;

  message += `

The Snack Merchant 🌰
WhatsApp: 068 759 7884
Email: info@thesnackmerchant.co.za
Website: www.thesnackmerchant.co.za`;

  return message;
}

  if (orderStatus === "Cancelled") {
  message += `${orderSummary}

Your order has been cancelled.

No further action is required. If you would still like to order, please place a new order through The Snack Merchant app or contact us via WhatsApp on 068 759 7884.`;

  message += `

The Snack Merchant 🌰
WhatsApp: 068 759 7884
Email: info@thesnackmerchant.co.za
Website: www.thesnackmerchant.co.za`;

  return message;
}

message += `

The Snack Merchant 🌰
WhatsApp: 068 759 7884
Email: info@thesnackmerchant.co.za
Website: www.thesnackmerchant.co.za`;

return message;
};

const generateInvoicePDF = (order) => {
  const doc = new jsPDF();

  const orderStatus = normalizeOrderStatus(order.order_status);
const paymentStatus = order.payment_status || "-";
const isManualOrder = order.order_type === "Manual Order";

  const isPaid =
    paymentStatus === "Paid" ||
    ["Paid", "Ready for Collection", "Dispatched", "Closed"].includes(orderStatus);

  const isFinal =
    ["Paid", "Ready for Collection", "Dispatched", "Closed"].includes(orderStatus);

  const invoiceTitle = isPaid || isFinal ? "PAID INVOICE" : "PRO FORMA INVOICE";

  const productsTotal = (order.items || []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );

  const deliveryFee = Number(order.delivery_fee || 0);
  const hasDeliveryFee = deliveryFee > 0;
  const finalTotal = Number(order.total_amount || productsTotal + deliveryFee);

  try {
    doc.addImage("/invoice-logo.png", "PNG", 18, 10, 28, 28);
  } catch (error) {
    console.warn("Invoice logo could not be loaded:", error);
  }

  doc.setFontSize(22);
  doc.setTextColor(212, 175, 55);
  doc.text("THE SNACK MERCHANT", 52, 22);

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text("Artisan Nuts • Dried Fruit • Snacks", 52, 30);

  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text("WhatsApp: 068 759 7884", 52, 38);
  doc.text("Email: info@thesnackmerchant.co.za", 52, 45);
  doc.text("Website: www.thesnackmerchant.co.za", 52, 52);

  doc.setFontSize(16);
  doc.setTextColor(isPaid || isFinal ? 20 : 160, isPaid || isFinal ? 120 : 90, 20);
  doc.text(invoiceTitle, 145, 20);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Invoice #: ${order.order_number}`, 145, 30);
  doc.text(`Date: ${new Date(order.created_at).toLocaleString()}`, 145, 38);

  if (!isManualOrder) {
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.rect(105, 55, 85, 35);

  doc.setFontSize(9);
  doc.text("Order Status", 109, 63);

  doc.setFontSize(11);
  const wrappedOrderStatus = doc.splitTextToSize(orderStatus || "-", 76);
  doc.text(wrappedOrderStatus, 109, 72);
}

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Customer Details", 20, 60);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Name: ${order.customer_name || "-"}`, 20, 70);
  doc.text(`Phone: ${order.customer_phone || "-"}`, 20, 78);
  doc.text(`Email: ${order.customer_email || "Not provided"}`, 20, 86);
  doc.text(`Order Type: ${order.order_type || "-"}`, 20, 94);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 20, 110);
  }

  autoTable(doc, {
    startY: hasDeliveryFee ? 122 : 114,
    head: [["Product", "Size", "Qty", "Unit Price", "Line Total"]],
    body: [
      ...(order.items || []).map((item) => {
        const unitPrice = Number(item.price || 0);
        const qty = Number(item.qty || 0);

        return [
          item.name || "-",
          item.size || "-",
          qty,
          `R${unitPrice.toFixed(2)}`,
          `R${(unitPrice * qty).toFixed(2)}`,
        ];
      }),
      ...(hasDeliveryFee
        ? [["PUDO Delivery", "-", 1, `R${deliveryFee.toFixed(2)}`, `R${deliveryFee.toFixed(2)}`]]
        : []),
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [212, 175, 55],
      textColor: [0, 0, 0],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [250, 248, 235],
    },
  });

  const finalY = doc.lastAutoTable.finalY + 12;

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`Products Total: R${productsTotal.toFixed(2)}`, 130, finalY);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 130, finalY + 8);
  }

  doc.setFontSize(14);
  doc.setTextColor(212, 175, 55);
  doc.text(
    `Final Total: R${finalTotal.toFixed(2)}`,
    130,
    hasDeliveryFee ? finalY + 18 : finalY + 10
  );

  let paymentY = hasDeliveryFee ? finalY + 25 : finalY + 22;

// Keep the payment section clear of the fixed footer.
// Payment Instructions is the longest section and extends about 68mm below paymentY.
const paymentSectionBottom =
  isPaid || isFinal
    ? paymentY + 18
    : paymentY + 68;

const footerSafeY = doc.internal.pageSize.height - 32;

if (paymentSectionBottom > footerSafeY) {
  doc.addPage();
  paymentY = 25;
}


const paymentNotRequiredYet =
  !isManualOrder &&
  [
    "New Order",
    "Pending Stock Confirmation",
  ].includes(orderStatus);

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);

  if (isPaid || isFinal) {
    doc.text("Payment Confirmation", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text("Payment has been received for this order.", 20, paymentY + 10);
    doc.text("Thank you for your purchase from The Snack Merchant.", 20, paymentY + 18);
  } else if (paymentNotRequiredYet) {
    const isCollectionOrder = order.order_type === "Collection";

    doc.text("Payment Status", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);

    doc.text("This is a pro forma invoice for order review only.", 20, paymentY + 10);
    doc.text("Payment is not required yet.", 20, paymentY + 18);

    if (isCollectionOrder) {
      doc.text(
        "We will confirm local Centurion stock availability before requesting payment.",
        20,
        paymentY + 28
      );
    } else {
      doc.text(
        "We will confirm your order before requesting payment.",
        20,
        paymentY + 28
      );
    }
  } else {
    doc.text("Payment Instructions", 20, paymentY);

    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);

    doc.text(
      "This is a pro forma invoice. Payment is required before collection or dispatch.",
      20,
      paymentY + 10
    );

    doc.text("EFT Banking Details:", 20, paymentY + 22);
    doc.text(`Bank: ${EFT_BANK}`, 20, paymentY + 30);
    doc.text(`Account Name: ${EFT_ACCOUNT_NAME}`, 20, paymentY + 38);
    doc.text(`Account Number: ${EFT_ACCOUNT_NUMBER}`, 20, paymentY + 46);
    doc.text(`Branch Code: ${EFT_BRANCH_CODE}`, 20, paymentY + 54);
    doc.text(`Reference: ${order.order_number || ""}`, 20, paymentY + 62);

    doc.text("For PayFast online payment, please use the secure payment link sent separately.", 20, paymentY + 68);
  }

  const pageHeight = doc.internal.pageSize.height;

  doc.setDrawColor(212, 175, 55);
  doc.line(20, pageHeight - 25, 190, pageHeight - 25);

  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);

  doc.text("The Snack Merchant • Quality You Can Taste", 20, pageHeight - 18);
  doc.text("WhatsApp: 068 759 7884", 20, pageHeight - 12);
  doc.text("Email: info@thesnackmerchant.co.za", 20, pageHeight - 6);

  if (isPaid || isFinal) {
    doc.text("Thank you for supporting The Snack Merchant.", 95, pageHeight - 6);
  } else {
    doc.setFontSize(8);
doc.setTextColor(80, 80, 80);
doc.text(
  "The Snack Merchant is not registered for VAT. No VAT has been charged on this invoice.",
  95,
  pageHeight - 12
);
    doc.text("Prices and stock availability are subject to confirmation.", 95, pageHeight - 6);
  }

  const blobUrl = doc.output("bloburl");
  window.open(blobUrl, "_blank");
};

const generateReceiptPDF = (order) => {
  const doc = new jsPDF();

  const orderStatus = normalizeOrderStatus(order.order_status);

  const productsTotal = (order.items || []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 0),
    0
  );

  const deliveryFee = Number(order.delivery_fee || 0);
  const hasDeliveryFee = deliveryFee > 0;
  const finalTotal = Number(order.total_amount || productsTotal + deliveryFee);

  try {
    doc.addImage("/invoice-logo.png", "PNG", 18, 10, 28, 28);
  } catch (error) {
    console.warn("Receipt logo could not be loaded:", error);
  }

  doc.setFontSize(22);
  doc.setTextColor(212, 175, 55);
  doc.text("THE SNACK MERCHANT", 52, 22);

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text("Artisan Nuts • Dried Fruit • Snacks", 52, 30);

  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text("WhatsApp: 068 759 7884", 52, 38);
  doc.text("Email: info@thesnackmerchant.co.za", 52, 45);
  doc.text("Website: www.thesnackmerchant.co.za", 52, 52);

  doc.setFontSize(14);
  doc.setTextColor(20, 120, 20);
  doc.text("PAYMENT RECEIPT", 145, 20);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Receipt #: ${order.order_number}`, 135, 30);
  doc.text(`Date: ${new Date().toLocaleString()}`, 135, 38);

  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.rect(105, 55, 85, 35);

  doc.setFontSize(9);
  doc.text("Receipt Status", 109, 63);

  doc.setFontSize(11);
  doc.text("PAID", 109, 72);

  doc.setFontSize(9);
  doc.text("Order Status", 109, 80);

  doc.setFontSize(11);
  const wrappedOrderStatus = doc.splitTextToSize(orderStatus || "-", 76);
  doc.text(wrappedOrderStatus, 109, 87);

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Customer Details", 20, 60);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Name: ${order.customer_name || "-"}`, 20, 70);
  doc.text(`Phone: ${order.customer_phone || "-"}`, 20, 78);
  doc.text(`Email: ${order.customer_email || "Not provided"}`, 20, 86);
  doc.text(`Order Type: ${order.order_type || "-"}`, 20, 94);

  autoTable(doc, {
    startY: 112,
    head: [["Product", "Size", "Qty", "Unit Price", "Line Total"]],
    body: [
      ...(order.items || []).map((item) => {
        const unitPrice = Number(item.price || 0);
        const qty = Number(item.qty || 0);

        return [
          item.name || "-",
          item.size || "-",
          qty,
          `R${unitPrice.toFixed(2)}`,
          `R${(unitPrice * qty).toFixed(2)}`,
        ];
      }),
      ...(hasDeliveryFee
        ? [["PUDO Delivery", "-", 1, `R${deliveryFee.toFixed(2)}`, `R${deliveryFee.toFixed(2)}`]]
        : []),
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [212, 175, 55],
      textColor: [0, 0, 0],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [250, 248, 235],
    },
  });

  const finalY = doc.lastAutoTable.finalY + 12;

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`Products Total: R${productsTotal.toFixed(2)}`, 130, finalY);

  if (hasDeliveryFee) {
    doc.text(`Delivery / PUDO Fee: R${deliveryFee.toFixed(2)}`, 130, finalY + 8);
  }

  doc.setFontSize(15);
  doc.setTextColor(20, 120, 20);
  doc.text(
    `Total Paid: R${finalTotal.toFixed(2)}`,
    130,
    hasDeliveryFee ? finalY + 18 : finalY + 10
  );

  const receiptY = hasDeliveryFee ? finalY + 35 : finalY + 28;

  doc.setFontSize(13);
  doc.setTextColor(212, 175, 55);
  doc.text("Payment Confirmation", 20, receiptY);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("Payment has been received for this order.", 20, receiptY + 10);
  doc.text("This receipt confirms payment received by The Snack Merchant.", 20, receiptY + 18);
  doc.text("Thank you for your purchase.", 20, receiptY + 26);

  const pageHeight = doc.internal.pageSize.height;

  doc.setDrawColor(212, 175, 55);
  doc.line(20, pageHeight - 25, 190, pageHeight - 25);

  doc.setFontSize(9);
  doc.setTextColor(80, 80, 80);
  doc.text("The Snack Merchant • Quality You Can Taste", 20, pageHeight - 18);
  doc.text("WhatsApp: 068 759 7884", 20, pageHeight - 12);
  doc.text("Email: info@thesnackmerchant.co.za", 20, pageHeight - 6);
  doc.text("Payment received. Thank you for supporting The Snack Merchant.", 95, pageHeight - 6);

  const blobUrl = doc.output("bloburl");
  window.open(blobUrl, "_blank");
};

  const decreaseQty = (id) => {
    setCart(
      cart
        .map((item) =>
          item.id === id ? { ...item, qty: Math.max(item.qty - 1, 0) } : item
        )
        .filter((item) => item.qty > 0)
    );
  };

  const increaseQty = (id) => {
    setCart(
      cart.map((item) =>
        item.id === id ? { ...item, qty: item.qty + 1 } : item
      )
    );
  };

  const removeFromCart = (id) => {
    setCart(cart.filter((item) => item.id !== id));
  };

  const productTotal = cart.reduce(
  (sum, item) => sum + item.price * item.qty,
  0
);

const total = productTotal + deliveryFee;

  const uploadProductImage = async (productCode, file) => {
  try {
    const formData = new FormData();

    formData.append("image", file);
    formData.append("productCode", productCode);

    const response = await axios.post(
      "http://localhost:5000/upload",
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      }
    );

    const imageUrl = response.data.imageUrl;

    setProductImages((prev) => ({
      ...prev,
      [productCode]: imageUrl,
    }));

  } catch (err) {
    console.error(err);

    showNotification(
  "Image upload failed. Please try again.",
  "error",
  "Image Upload Error"
);
  }
};

  const buildOrderPayload = () => {
  const orderStatus =
    customer.orderType === "Collection"
      ? "Pending Stock Confirmation"
      : "Awaiting Payment";

  const paymentStatus =
    customer.orderType === "Collection"
      ? "Pending Stock Confirmation"
      : "Awaiting Payment";
const gaClientId = localStorage.getItem("ga_client_id") || null;
  return {
    customerName: customer.name,
    customerPhone: customer.phone,
    customerEmail: customer.email,
    orderType: customer.orderType,
    paymentMethod: persistedPaymentMethod(customer.orderType, paymentMethod),
    deliveryAddress: customer.address,
    customerNotes: customer.notes,
    items: cart,
    totalAmount: total,
    deliveryFee: deliveryFee,
    gaClientId,
    orderStatus,
    paymentStatus,
  };
};

const validateOrderDetails = () => {
  if (!["Collection","Delivery"].includes(customer.orderType) || (customer.orderType === "Delivery" && customerDeliveryQuote.fee === null)) {
    showNotification(customerDeliveryQuote.error || "Choose delivery or collection.", "warning", "Delivery details required");
    return false;
  }
  if (cart.length === 0) {
    showNotification(
  "Your cart is empty. Please add products before placing an order.",
  "warning",
  "Empty Cart"
);
    return false;
  }

  if (!customer.name.trim() || !customer.phone.trim()) {
  showNotification(
  "Please enter your name and phone number before placing the order.",
  "warning",
  "Customer Details Required"
);
    return false;
  }

  if (customer.orderType === "Delivery" && !customer.address.trim()) {
    showNotification(
  "Please enter your delivery address.",
  "warning",
  "Delivery Address Required"
);
    return false;
  }

  return true;
};


const resetCheckoutForm = () => {
  if(!RECOVERY_ENABLED)clearSavedCustomerBasket();
  setCustomer({
    name: "",
    phone: "",
    email: "",
    orderType: "",
    address: "",
    notes: "",
  });
  setPaymentMethod("EFT / Proof of Payment");
  setShowOrderConfirm(false);
  setShowEftConfirm(false);
};

const refreshRecoveryState = () => {recoverySnapshot.current=localStorage.getItem(recoveryStorageKey);setRecoveryState(readRecovery(localStorage,recoveryStorageKey));};
const acceptRecoveredOrder = (entry, order) => {
  const saved = recordRecovery(localStorage,recoveryStorageKey,entry,order);
  // Never clear an unrelated basket, including one modified in another tab.
  if (basketIdentity(cart) === entry.basket) {
    const sharedIdentity=basketIdentity(recoverCart(localStorage.getItem(basketKey),productOptions,makeCustomerCartLine).lines);
    if(sharedIdentity===entry.basket){
      clearSavedCustomerBasket();
      resetCheckoutForm();
    }
    else {setStaleCheckout(true);setBasketNotice("");}
  }
  finishRecovery(localStorage,recoveryStorageKey,saved);
  refreshRecoveryState();setRecoveryRetry(false);
  setRecoveryMessage(`Order ${order.order_number} saved. ${paymentGuidance(order)}`);
};
const checkRecoveredOrder = async (entry = null) => {
  if (!RECOVERY_ENABLED || submissionLock.current || !basketReady) return;
  if(staleCheckout){showNotification("Refresh this page to continue with the latest checkout information.","warning","Checkout updated");return;}
  submissionLock.current=true;setCheckoutBusy(true);
  try {
    await withCheckoutLock(navigator.locks,recoveryStorageKey,async()=>{
    assertRecoverySnapshot(localStorage,recoveryStorageKey,recoverySnapshot.current);
    const state=readRecovery(localStorage,recoveryStorageKey);
    const target=entry || state.active;
    if(!target)return;
    const active=state.active?.token===target.token;
    const order=await recoveryRequest(API_BASE_URL,target.token);
    if(!order){
      if(active){setRecoveryRetry(true);setRecoveryMessage("No saved order found yet. If you retry, use the original checkout and re-enter the same details. The same submission reference will be reused.");}
      else setRecoveryMessage("This saved order could not be found. Contact us before paying again.");
      return;
    }
    if(active)acceptRecoveredOrder(target,order);
    else setRecoveryMessage(`Order ${order.order_number}: ${order.order_status} / ${order.payment_status}. ${paymentGuidance(order)}`);
    let guidance=paymentGuidance(order);
    if(ISOLATED_INTEGRATION && order.payment_method==='PayFast'){
      const status=await paymentAttemptRequest(API_BASE_URL,target.token);
      guidance=attemptMessage(status);
      setRecoveryMessage(`Order ${order.order_number}: ${guidance}`);
    }
    showNotification(`Order ${order.order_number}. ${guidance}`,"info","Order status checked");
    });
  }catch(error){setRecoveryMessage(error.message||"Order recovery is temporarily unavailable. Please check again.");}
  finally{submissionLock.current=false;setCheckoutBusy(false);}
};
useEffect(()=>{
  if(!RECOVERY_ENABLED||!showShop||!basketReady||!recoveryState.active||recoveryAutoChecked.current)return;
  recoveryAutoChecked.current=true;void checkRecoveredOrder();
},[showShop,basketReady,recoveryState.active?.token]);

const saveOrderOnly = async () => {
  if (!validateOrderDetails()) {
    throw new Error("Order validation failed");
  }

  const payload = buildOrderPayload();
  if (ISOLATED_INTEGRATION) {
    const expectedStatus = payload.orderType === "Collection" ? "Pending Stock Confirmation" : "Awaiting Payment";
    if (payload.orderStatus !== expectedStatus || payload.paymentStatus !== expectedStatus || payload.items.length !== cart.length || payload.totalAmount !== productTotal + deliveryFee || (payload.orderType === "Collection" && (payload.deliveryFee !== 0 || payload.paymentMethod !== "Pending after stock confirmation"))) throw new Error("Test order payload failed validation");
    if (customer.orderType === "Delivery" && paymentMethod === "Pay Online" && payload.paymentMethod !== "PayFast") throw new Error("Test payment method failed validation");
    if (RECOVERY_ENABLED) {
      const entry=beginRecovery(localStorage,recoveryStorageKey,cart);
      refreshRecoveryState();setRecoveryRetry(false);
      try {
        const order=await recoveryRequest(API_BASE_URL,entry.token,payload);
        acceptRecoveredOrder(entry,order);return order;
      } catch(error) {
        setRecoveryMessage("The order response was interrupted. Use Check previous order before submitting again.");
        throw error;
      }
    }
    return { id: "fixture-only", order_number: "TEST-" + Date.now() };
  }
  // Re-read current pricing before submitting. Changed totals require a fresh customer review.
  const latest = await axios.get(`${API_BASE_URL}/product-pricing`);
  const pricing = latest.data;
  if (!pricing || typeof pricing !== "object" || Array.isArray(pricing)) throw new Error("Current prices could not be verified. Refresh before placing your order.");
  if (cart.some(l => {
    const key = getPricingKey(l.code,l.size);
    const variant = catalog.find(p=>p.code===l.code)?.variants.find(v=>v.size===l.size);
    return !variant || calculateSellingPrice(pricing[key] ?? supplierWholesalePrices[key] ?? Number(variant.price || 0)) !== l.price;
  })) {
    setProductPricing(pricing);
    setBasketNotice("Prices changed. Please review your basket and confirm again.");
    throw new Error("Prices changed; review the basket before placing your order.");
  }
  // Keep a local non-PII marker if the request outcome becomes uncertain. No blind second POST.
  localStorage.setItem("tsm-order-submission-uncertain", "1");
  const response = await fetch(`${API_BASE_URL}/orders`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
  const errorData = await response.json().catch(() => ({}));
  throw new Error(
    errorData.error ||
    errorData.message ||
    `Failed to save order (HTTP ${response.status})`
  );
}

 const data = await response.json();

if (!data.success || !data.order) {
  throw new Error("Order could not be saved");
}

if (customer.orderType === "Delivery" && paymentMethod === "Pay Online") {
  localStorage.setItem("pendingPayfastOrderId", data.order.id);
  localStorage.setItem("tsm-pending-order-reference", data.order.order_number);
  setPendingReference(data.order.order_number);
}
clearSavedCustomerBasket();
localStorage.removeItem("tsm-order-submission-uncertain");
await loadOrders();

// Google Analytics - successful order submission
if (typeof window.gtag === "function") {
  try { ReactGA.event("order_submitted", {
    transaction_id: data.order.order_number,
    value: Number(data.order.total || 0),
    currency: "ZAR",
items: cart.map((item) => ({
  item_id: item.code,
  item_name: item.name,
  item_variant: item.size,
  price: Number(item.price || 0),
  quantity: Number(item.qty || 1),
})),
  }); } catch (analyticsError) { console.warn("Order analytics unavailable", analyticsError); }
}

return data.order;
};

const submitEftOrder = async () => {
  try {
    if (!ISOLATED_INTEGRATION) ReactGA.event("begin_checkout", {
  currency: "ZAR",
  value: Number(total),
  items: cart.map((item) => ({
    item_id: item.code,
    item_name: item.name,
    item_variant: item.size,
    quantity: item.qty,
    price: Number(item.price),
  })),
});
    const savedOrder = await saveOrderOnly();

if (ISOLATED_INTEGRATION && !RECOVERY_ENABLED) clearSavedCustomerBasket();
setOrderSuccessNumber(savedOrder.order_number);

setOrderSuccessType(
  customer.orderType === "Collection" ? "collection" : "eft"
);
    setShowOrderConfirm(false);
    setShowOrderSuccess(true);
  } catch (error) {
    console.error("EFT order error:", error);
    showNotification(
  "We could not confirm whether your order was saved. " + (RECOVERY_ENABLED ? "Please use Check previous order before submitting your order again." : "Please contact us before retrying."),
  "warning",
  "Order confirmation interrupted"
);
  }
};

const payWithPayFast = async () => {
  try {
    if (!ISOLATED_INTEGRATION) ReactGA.event("begin_checkout", {
      currency: "ZAR",
      value: Number(total),
      items: cart.map((item) => ({
        item_id: item.code,
        item_name: item.name,
        item_variant: item.size,
        quantity: item.qty,
        price: Number(item.price),
      })),
    });

    const savedOrder = await saveOrderOnly();
    if (ISOLATED_INTEGRATION) {
      if(RECOVERY_ENABLED){
        const entry=readRecovery(localStorage,recoveryStorageKey).recent.find(e=>e.order?.id===savedOrder.id && e.order?.order_number===savedOrder.order_number);
        if(!entry)throw new Error("Saved order reference unavailable.");
        try{
          const status=await paymentAttemptRequest(API_BASE_URL,entry.token,true);
          setRecoveryMessage(`Order ${savedOrder.order_number}: ${attemptMessage(status)}`);
          showNotification(`Isolated test only. Order ${savedOrder.order_number}. ${attemptMessage(status)}`,"info","Payment attempt recorded");
        }catch{
          showNotification(`Order ${savedOrder.order_number} was saved. Check My Orders before paying again.`,"warning","Payment confirmation pending");
        }
        return;
      }
      clearSavedCustomerBasket();
      setOrderSuccessNumber(savedOrder.order_number);
      setOrderSuccessType("fixture-payfast");
      setShowOrderSuccess(true);
      return;
    }
    localStorage.setItem("pendingPayfastOrderId", savedOrder.id);
    setCheckoutBlocked("Your order has been saved. If payment does not open, contact us on WhatsApp 068 759 7884 for the existing order. Do not place another order.");

    const response = await fetch(
      `${API_BASE_URL}/orders/${savedOrder.id}/create-payment-link`,
      {
        method: "POST",
      }
    );

    const data = await response.json();

    if (!response.ok || !data.paymentUrl) {
      showNotification(
        "Your order was saved, but the PayFast payment link could not be created. Please contact us before trying again.",
        "warning",
        "Order Saved - Payment Pending"
      );
      return;
    }

    window.location.href = data.paymentUrl;
  } catch (error) {
    console.error("PayFast error:", error);
    showNotification(
  RECOVERY_ENABLED ? "We could not confirm whether your order was saved. Please use Check previous order before submitting your order again." : "Payment could not be started. If the order was saved, contact us for the existing order before trying again.",
  "warning",
  RECOVERY_ENABLED ? "Order confirmation interrupted" : "Payment Error"
);
  }
};

const submitCustomerCheckout = async () => {
  if (submissionLock.current || staleCheckout || checkoutBlocked || !basketReady || !pricingReady || !validateOrderDetails()) return;
  if (RECOVERY_ENABLED) {
    try { const state=readRecovery(localStorage,recoveryStorageKey); if(state.active&&!recoveryRetry)return; }
    catch {showNotification("Saved checkout recovery could not be read. Contact us before trying again.","warning","Order recovery");return;}
  }
  if (!ISOLATED_INTEGRATION && (localStorage.getItem("pendingPayfastOrderId") || localStorage.getItem("tsm-order-submission-uncertain"))) {
    setCheckoutBlocked("A previous order may already have been saved. Contact us before placing another order."); return;
  }
  submissionLock.current=true;setCheckoutBusy(true);
  try {
    const submit = async()=>{
      if(RECOVERY_ENABLED){
        assertRecoverySnapshot(localStorage,recoveryStorageKey,recoverySnapshot.current);
        const current=readRecovery(localStorage,recoveryStorageKey);
        if(current.active&&!recoveryRetry)throw new Error("Check your previous order before submitting again.");
        if(basketIdentity(recoverCart(localStorage.getItem(basketKey),productOptions,makeCustomerCartLine).lines)!==basketIdentity(cart))throw new Error("Your basket changed in another tab. Refresh before continuing.");
      }
      if (customer.orderType === "Delivery" && paymentMethod === "Pay Online") await payWithPayFast();
      else await submitEftOrder();
    };
    if(RECOVERY_ENABLED)await withCheckoutLock(navigator.locks,recoveryStorageKey,submit);else await submit();
  } catch(error){showNotification(error.message,"warning","Checkout unavailable");}
  finally {
    if (!ISOLATED_INTEGRATION && (localStorage.getItem("pendingPayfastOrderId") || localStorage.getItem("tsm-order-submission-uncertain"))) setCheckoutBlocked("An order may already have been saved. Please contact us on WhatsApp 068 759 7884 to confirm the existing order before retrying.");
    submissionLock.current=false;setCheckoutBusy(false);
  }
};

if (!showShop) {
const productHighlights = [
  {
    title: "Premium Nuts",
    image: "/website/Mixed Nuts.png"
  },
  {
    title: "Dried Fruit",
    image: "/website/Dried fruit mix.png"
  },
  {
    title: "Seeds & Health Pantry",
    image: "/website/Seeds and Healthy Pantry.jpg.png"
  },
  {
    title: "Chocolate & Yoghurt Treats",
    image: "/website/Milky Bar Almonds.png"
  },
  {
    title: "Honey",
    image: "/website/Crazy Bee Honey GlassBottle.png"
  },
  {
    title: "Gift Packs & Events",
    image: "/website/Gift Packs.jpg.png"
  }
];
if (selectedCategoryPage) {
  const categoryContent = {
"premium-nuts": {
  eyebrow: "Premium Nuts • Online Shopping • South Africa",
  title: "Premium Nuts Online in South Africa",
  heroImage: "/website/Premium Nuts/PremiumNutsBanner.jpg",
  description:
    "Shop premium nuts from The Snack Merchant, including cashews, almonds, macadamias, pistachios, pecans and mixed nuts. Order online for nationwide delivery across South Africa, with collection available in Centurion. Explore our nut range, discover where these favourites are grown and learn more about their origins and nutrition.",
  learnMoreTitle: "Learn More About Premium Nuts",
    worldIntro:
  "Premium nuts are grown in very specific climates, from warm orchards in South Africa to historic growing regions across the world.",
    items: [
    {
      title: "Almonds",
      image: "/website/Premium Nuts/Almonds 1.jpg",
      description:
        "Almonds are actually seeds, not true nuts, and belong to the same family as peaches and apricots."
    },
    {
      title: "Cashews",
      image: "/website/Premium Nuts/Cashew 1.jpg",
      description:
        "Cashews grow beneath the colourful cashew apple and are harvested by hand in many regions."
    },
    {
      title: "Macadamias",
      image: "/website/Premium Nuts/Mac 1.jpg",
      description:
        "Macadamia trees can take up to 10 years before producing commercial harvests and may produce for over 100 years."
    },
    {
      title: "Pistachios",
      image: "/website/Premium Nuts/Pista 1.jpg",
      description:
        "Pistachios have been enjoyed for more than 9,000 years and were once considered a royal delicacy."
    },
    {
      title: "Pecans",
      image: "/website/Premium Nuts/Pecan 1.jpg",
      description:
        "Pecans are native to North America and are naturally rich in healthy fats and antioxidants."
    },
    {
      title: "Mixed Nuts",
      image: "/website/Premium Nuts/Mix 2.jpg",
      description:
        "Mixed nuts combine a variety of textures, flavours and nutrients into one convenient snack."
    }
  ],
  didYouKnow: [
    {
      stat: "9,000 Years",
      title: "Ancient Snack",
      text: "Pistachios are among the oldest cultivated nuts known to mankind."
    },
    {
      stat: "100 Years",
      title: "Long-Living Orchards",
      text: "A healthy macadamia orchard can remain productive for generations."
    },
    {
      stat: "Not True Nuts",
      title: "Almond Surprise",
      text: "Almonds are seeds from a fruit rather than true botanical nuts."
    }
  ],
  growingRegions: [
  {
    nut: "Almonds",
    regions: ["USA", "Spain", "Australia"]
  },
  {
    nut: "Cashews",
    regions: ["Vietnam", "India", "Africa"]
  },
  {
    nut: "Macadamias",
    regions: ["South Africa", "Australia"]
  },
  {
    nut: "Pistachios",
    regions: ["USA", "Iran", "Turkey"]
  },
  {
    nut: "Pecans",
    regions: ["USA", "Mexico"]
  }
],
  nutritionFacts: [
  {
    title: "Protein",
    value: "Muscle Support",
    description:
      "Protein helps support muscle maintenance and contributes to feelings of fullness."
  },
  {
    title: "Healthy Fats",
    value: "Natural Energy",
    description:
      "Nuts contain beneficial fats that provide long-lasting energy throughout the day."
  },
  {
    title: "Fibre",
    value: "Digestive Health",
    description:
      "Fibre supports healthy digestion and helps maintain balanced eating habits."
  },
  {
    title: "Vitamin E",
    value: "Antioxidant Power",
    description:
      "Many nuts naturally contain Vitamin E, an important antioxidant nutrient."
  }
],
   learnMore: [
  {
  title: "How Macadamias Are Harvested",
  description: "See how macadamias are grown, harvested and processed before becoming a premium snack.",
  url: "https://www.youtube.com/watch?v=EN2V5uHuqi4"
},
  {
  title: "The Story of Pistachios",
  description: "Learn why pistachios are one of the oldest and most fascinating nuts in the world.",
  url: "https://www.youtube.com/watch?v=CqPzt8d922E"
},
  {
  title: "How Cashews Grow",
  description: "Discover why cashews are one of the most unusual nuts to grow and harvest.",
  url: "https://www.youtube.com/watch?v=ns-lKaXx-BU"
},
  {
  title: "Almond Farming Explained",
  description: "Explore how almonds are cultivated and why they are so popular worldwide.",
  url: "https://www.youtube.com/watch?v=ql9NIPilcPI"
},
]
},

"dried-fruit": {
  eyebrow: "Dried Fruit • Online Shopping • South Africa",
  title: "Dried Fruit Online in South Africa",
  description:
    "Shop dried fruit from The Snack Merchant, including dried mango, raisins, dates, dried apricots, peaches and our colourful diced fruit range. Order online for nationwide delivery across South Africa, with collection available in Centurion. Explore our dried fruit range and discover more about these naturally convenient and flavourful snacks.",
learnMoreTitle: "Learn More About Dried Fruit",
    worldIntro:
  "Different fruits thrive in different climates around the world, from tropical mango farms in South Africa and India to historic date-growing regions across the Middle East.",
  items: [
  {
    title: "Dried Mango",
    image: "/website/Dried Fruit/Dried Fruit 5.jpg",
    description:
      "Mango is often dried to preserve its tropical flavour while creating a chewy texture and concentrated natural sweetness."
  },
  {
    title: "Diced Fruit Range",
    image: "/website/Dried Fruit/Diced Fruit 1.jpg",
    description:
      "Colourful fruit cubes are popular in baking, snack mixes and lunchboxes because they add sweetness and texture."
  },
  {
    title: "Raisins",
    image: "/website/Dried Fruit/Raisins.jpg",
    description:
      "Raisins are dried grapes and have been enjoyed for thousands of years as a naturally sweet, energy-rich snack."
  },
  {
    title: "Dates",
    image: "/website/Dried Fruit/Dates.jpg",
    description:
      "Dates have long been valued as a naturally sweet energy source across the Middle East and North Africa."
  },
  {
    title: "Apricots & Peaches",
    image: "/website/Dried Fruit/Dried Fruit 7.jpg",
    description:
      "Dried apricots and peaches are popular for their sweet flavour, vibrant colour and naturally chewy texture."
  }

],

  didYouKnow: [
    {
      stat: "Ancient Method",
      title: "Natural Preservation",
      text: "Drying fruit is one of the oldest food preservation techniques used by humans."
    },
    {
      stat: "5x Smaller",
      title: "Concentrated Flavour",
      text: "Fruit shrinks significantly during drying as water is removed and flavour becomes concentrated."
    },
    {
      stat: "Travel Food",
      title: "Portable Energy",
      text: "Dried fruit became popular because it stores well and provides convenient natural energy."
    }
  ],

  growingRegions: [
    {
      nut: "Mango",
      regions: ["South Africa", "India", "Thailand"]
    },
    {
      nut: "Grapes",
      regions: ["South Africa", "USA", "Turkey"]
    },
    {
      nut: "Dates",
      regions: ["Saudi Arabia", "Egypt", "UAE"]
    },
    {
      nut: "Cranberries",
      regions: ["USA", "Canada"]
    }
  ],

  nutritionFacts: [
    {
      title: "Fruit Sugars",
      value: "Natural Energy",
      description:
        "Dried fruit contains concentrated natural fruit sugars that provide quick energy."
    },
    {
      title: "Fibre",
      value: "Digestive Health",
      description:
        "Many dried fruits are naturally rich in fibre which supports healthy digestion."
    },
    {
      title: "Potassium",
      value: "Minerals",
      description:
        "Several dried fruits provide potassium which helps support normal body functions."
    },
    {
      title: "Plant Compounds",
      value: "Antioxidants",
      description:
        "Colourful fruits naturally contain antioxidant compounds."
    }
  ],

  learnMore: [
  {
    title: "How Raisins Are Made",
    description:
      "Discover how grapes are transformed into one of the world's most popular dried fruits.",
    url: "https://www.youtube.com/watch?v=smnz5qVzTrA"
  },
  {
    title: "The History of Dates",
    description:
      "Explore the farming and history behind one of humanity's oldest cultivated fruits.",
    url: "https://www.youtube.com/watch?v=YmbU5XYGhQ4"
  },
  {
    title: "How Mango Is Dried",
    description:
      "See how tropical mangoes are processed into chewy dried fruit snacks.",
    url: "https://www.youtube.com/watch?v=OEE3bUNmQ7A"
  },
  {
  title: "The Science of Food Drying",
  description:
    "Discover how removing moisture helps preserve fruit and concentrate flavour.",
  url: "https://www.youtube.com/watch?v=WcKJi-UZlac"
}
]
},

   "seeds-health": {
  eyebrow: "Seeds • Healthy Pantry • Online Shopping",
  title: "Seeds & Healthy Pantry Online in South Africa",
  heroImage: "/website/Seeds/Healthy.jpg",
  description:
    "Shop seeds and healthy pantry favourites from The Snack Merchant, including chia seeds, linseed, pumpkin seeds, sesame seeds, sunflower seeds and trail mixes. Order online for nationwide delivery across South Africa, with collection available in Centurion. Explore our range and learn more about these versatile everyday pantry favourites.",
  worldIntro:
    "Seeds and health pantry foods are grown across many regions of the world, from chia fields in Latin America to sesame, sunflower and grain-producing regions across Africa, Europe and Asia.",
  learnMoreTitle: "Learn More About Seeds & Health Pantry",

  items: [
    {
      title: "Chia Seeds",
      image: "/website/Seeds/Chia.jpg",
      description:
        "Tiny seeds packed with fibre, omega-3 fatty acids and plant-based nutrition."
    },
    {
      title: "Linseed",
      image: "/website/Seeds/Linseed.jpg",
      description:
        "A traditional seed valued for fibre, plant-based omega-3 and everyday wellness."
    },
    {
      title: "Pumpkin Seeds",
      image: "/website/Seeds/pumpkin.jpg",
      description:
        "Crunchy green seeds naturally rich in minerals, protein and healthy fats."
    },
    {
      title: "Sesame Seeds",
      image: "/website/Seeds/Sesame.jpg",
      description:
        "One of the world's oldest cultivated crops, used in baking, cooking and traditional foods."
    },
    {
      title: "Sunflower Seeds",
      image: "/website/Seeds/Sunflower.jpg",
      description:
        "Popular seeds valued for their crunch, healthy fats and Vitamin E."
    },
    
 {
  title: "Trail Mixes",
  image: "/website/Seeds/Trail Mix.jpg",
  description:
    "Convenient snack blends combining seeds, fruit and nuts for energy, texture and variety."
},
  ],

  didYouKnow: [
    {
      stat: "Aztec Fuel",
      title: "Chia History",
      text: "Chia seeds were valued by ancient civilizations as an energy-rich food."
    },
    {
      stat: "Oldest Crops",
      title: "Sesame Heritage",
      text: "Sesame is one of the oldest oilseed crops cultivated by humans."
    },
    {
  stat: "10,000 Years",
  title: "Barley Heritage",
  text: "Barley was one of the world's first cultivated crops and has been grown for more than 10,000 years."
}
  ],

  growingRegions: [
    {
      nut: "Chia",
      regions: ["Mexico", "Argentina", "Bolivia"]
    },
    {
      nut: "Linseed",
      regions: ["Canada", "Russia", "China"]
    },
    {
      nut: "Pumpkin",
      regions: ["China", "Ukraine", "USA"]
    },
    {
      nut: "Sunflower",
      regions: ["Ukraine", "Russia", "Argentina"]
    },
    {
      nut: "Sesame",
      regions: ["India", "Sudan", "Ethiopia"]
    }
  ],

  nutritionFacts: [
    {
      title: "Plant Protein",
      value: "Everyday Fuel",
      description:
        "Many seeds provide plant-based protein that supports balanced everyday eating."
    },
    {
      title: "Omega-3",
      value: "Healthy Fats",
      description:
        "Chia and linseed are well known for naturally occurring plant-based omega-3 fats."
    },
    {
      title: "Fibre",
      value: "Digestive Health",
      description:
        "Seeds and oats can contribute dietary fibre for digestive wellness."
    },
    {
      title: "Minerals",
      value: "Natural Nutrients",
      description:
        "Pumpkin, sesame and sunflower seeds contain minerals such as magnesium and zinc."
    }
  ],

learnMore: [
  {
    title: "How Chia Seeds Grow",
    description:
      "Travel to the fields where chia is cultivated and discover how this ancient Aztec superfood became a modern health staple.",
    url: "https://www.youtube.com/watch?v=lVBgSzzsYtE"
  },
  {
    title: "The Story of Sesame",
    description:
      "Explore the fascinating history of sesame, one of the world's oldest cultivated crops, and its journey across civilizations.",
    url: "https://www.youtube.com/watch?v=q-zQNKe3Lak"
  },
 {
  title: "Barley: The Ancient Grain",
  description:
    "Learn how barley became one of the world's earliest cultivated grains and why it remains an important pantry staple today.",
  url: "https://www.youtube.com/watch?v=33AsVbHtLm8"
},
  {
    title: "Why Seeds Are Nutrient Dense",
    description:
      "Learn why tiny seeds naturally contain concentrated fibre, minerals, healthy fats and plant-based nutrition.",
    url: "https://www.youtube.com/watch?v=xLQFhfSpaGc"
  }
]
},
   "chocolate-yoghurt": {
  eyebrow: "Chocolate • Yoghurt Treats • Online Shopping",
  title: "Chocolate & Yoghurt Treats Online in South Africa",
  heroImage: "/website/Chocolate & Yoghurt/Yogurt.jpg",
  description:
    "Shop chocolate and yoghurt treats from The Snack Merchant, including chocolate-coated almonds, peanuts and cashews, creamy yoghurt treats and colourful candy favourites. Order online for nationwide delivery across South Africa, with collection available in Centurion. Explore our range of sweet, crunchy and indulgent snack treats.",
 items: [
  {
    title: "Chocolate Almonds",
    image: "/website/Chocolate & Yoghurt/Choc Almonds.jpg",
    description:
      "Premium almonds coated in smooth chocolate for a rich and satisfying treat."
  },
  {
    title: "Chocolate Peanuts",
    image: "/website/Chocolate & Yoghurt/Choc Peanuts.jpg",
    description:
      "Crunchy peanuts covered in chocolate and enjoyed as a timeless snack favourite."
  },
  {
    title: "Chocolate Cashews",
    image: "/website/Chocolate & Yoghurt/Choc Cashew.jpg",
    description:
      "Creamy cashews paired with chocolate to create a luxurious sweet-and-nutty combination."
  },
  {
    title: "Milky Bar Almonds",
    image: "/website/Chocolate & Yoghurt/Milky Bar Almonds.jpg",
    description:
      "A creamy white chocolate coating surrounding premium almonds."
  },
  {
    title: "Yoghurt Treats",
    image: "/website/Chocolate & Yoghurt/Yogurt.jpg",
    description:
      "Smooth yoghurt-coated snacks combining sweetness with a creamy finish."
  },
  {
    title: "Candy & Chocolate Mixes",
    image: "/website/Chocolate & Yoghurt/Spec Eggs.jpg",
    description:
      "Colourful candy-coated treats perfect for sharing, gifting and celebrations."
  }
],
didYouKnow: [
  {
    stat: "4,000 Years",
    title: "Chocolate Origins",
    text: "Chocolate traces its roots to ancient Central American civilizations that first cultivated cacao."
  },
  {
    stat: "Worldwide Favourite",
    title: "Candy Culture",
    text: "Every country has unique confectionery traditions and sweet treats enjoyed for generations."
  },
  {
    stat: "Sweet & Crunchy",
    title: "Coated Nuts",
    text: "Combining nuts with chocolate creates one of the world's most popular snack combinations."
  }
],
growingRegions: [
  {
    nut: "Cacao",
    regions: ["Ghana", "Ivory Coast", "Ecuador"]
  },
  {
    nut: "Almonds",
    regions: ["USA", "Spain", "Australia"]
  },
  {
    nut: "Peanuts",
    regions: ["China", "India", "USA"]
  },
  {
    nut: "Sugar",
    regions: ["Brazil", "India", "Thailand"]
  },
  {
    nut: "Vanilla",
    regions: ["Madagascar", "Indonesia", "Mexico"]
  }
],
nutritionFacts: [
  {
    title: "Energy",
    value: "Quick Fuel",
    description:
      "Chocolate and confectionery products provide convenient energy for active lifestyles."
  },
  {
    title: "Cacao",
    value: "Natural Compounds",
    description:
      "Cacao naturally contains plant compounds that contribute to its unique flavour profile."
  },
  {
    title: "Nuts",
    value: "Crunch & Texture",
    description:
      "Almonds, peanuts and cashews add texture, flavour and nutritional value."
  },
  {
    title: "Treat Balance",
    value: "Enjoy In Moderation",
    description:
      "Treat foods are best enjoyed as part of a balanced and varied diet."
  }
],
learnMoreTitle: "Learn More About Chocolate & Candy Treats",

learnMore: [
  {
    title: "The Story of Chocolate",
    description:
      "Explore how cacao became one of the world's most loved ingredients.",
    url: "https://www.youtube.com/watch?v=ibjUpk9Iagk"
  },
  {
    title: "How Chocolate Is Made",
    description:
      "See how cacao beans are processed into smooth chocolate.",
    url: "https://www.youtube.com/watch?v=P_JuQCiKWUc"
  },
  {
    title: "How Hard Candy Is Made",
    description:
      "See how traditional hard candy is stretched, shaped and turned into colourful sweets.",
    url: "https://www.youtube.com/watch?v=6MoBvV12C58"
  },
{
  title: "Lemon Yogurt Coated Almonds",
  description:
    "See how yogurt coatings are combined with almonds to create a creamy, tangy confectionery snack.",
  url: "https://www.youtube.com/watch?v=-DkUPNh3pOM"
}
],
},

 "honey": {
  eyebrow: "Honey • Honey Roasted Treats • Online Shopping",
  title: "Honey & Honey Roasted Treats Online in South Africa",
  heroImage: "/website/Honey/Hon 2.jpg",
  description:
    "Shop honey and honey-inspired treats from The Snack Merchant, including pure honey, raw honey, honey roasted peanuts, honey roasted bananas and honey sesame cashews. Order online for nationwide delivery across South Africa, with collection available in Centurion. Explore our range and discover more about honey, bees and this naturally sweet favourite.",
  worldIntro:
    "Honey is produced on every continent except Antarctica, with unique flavours and traditions shaped by local flowers, climates and bee species.",
  learnMoreTitle: "Learn More About Honey",

  items: [
    {
      title: "Pure Honey",
      image: "/website/Honey/Hon 1.jpg",
      description:
        "Natural honey collected by bees and enjoyed for its sweetness, colour and versatility."
    },
    {
      title: "Raw Honey",
      image: "/website/Honey/Hon 2.jpg",
      description:
        "Minimally processed honey that keeps more of its natural character and flavour."
    },
    {
      title: "Honey Jars",
      image: "/website/Honey/Hon 3.jpg",
      description:
        "Honey can vary in colour, aroma and taste depending on the flowers visited by bees."
    },
    {
      title: "Honey Roasted Peanuts",
      image: "/website/Honey/Honey Roasted Peanuts.jpg",
      description:
        "Crunchy peanuts coated with honey for a sweet-and-savoury snack experience."
    },
    {
      title: "Honey Roasted Bananas",
      image: "/website/Honey/Honey Roasted Bananas.jpg",
      description:
        "Sweet banana slices enhanced with the rich flavour of honey."
    },
    {
      title: "Honey Sesame Cashews",
      image: "/website/Honey/Honey Sesame Roasted Cashew.jpg",
      description:
        "Premium cashews combined with honey and sesame for a unique gourmet treat."
    }
  ],
  didYouKnow: [
  {
    stat: "Never Spoils",
    title: "Ancient Honey",
    text: "Honey has been found preserved in ancient Egyptian tombs thousands of years old."
  },
  {
  stat: "55,000 Miles",
  title: "One Jar Of Honey",
  text: "A bee colony may collectively fly the equivalent of more than twice around the Earth to produce a single jar of honey."
},
  {
    stat: "Flower Powered",
    title: "Unique Flavour",
    text: "Honey changes colour, aroma and taste depending on the flowers visited by the bees."
  }
],

growingRegions: [
  {
    nut: "Fynbos Honey",
    regions: ["South Africa"]
  },
  {
    nut: "Manuka Honey",
    regions: ["New Zealand"]
  },
  {
    nut: "Acacia Honey",
    regions: ["Hungary", "Romania"]
  },
  {
  nut: "Sidr Honey",
  regions: ["Yemen", "Saudi Arabia"]
},
  {
    nut: "Orange Blossom",
    regions: ["Spain", "Mexico"]
  }
],

nutritionFacts: [
  {
    title: "Natural Sugars",
    value: "Quick Energy",
    description:
      "Honey contains natural sugars that provide fast, convenient energy."
  },
  {
    title: "Floral Variety",
    value: "Unique Taste",
    description:
      "The flowers bees visit influence honey colour, aroma and flavour."
  },
  {
    title: "Bee Enzymes",
    value: "Natural Process",
    description:
      "Bees add enzymes that help transform nectar into honey."
  },
  {
    title: "Trace Nutrients",
    value: "Small Amounts",
    description:
      "Honey can contain tiny amounts of minerals, plant compounds and pollen."
  }
],

learnMore: [
  {
    title: "Why Honey Never Spoils",
    description:
      "Discover the science behind honey's long shelf life and why ancient honey can remain preserved for thousands of years.",
    url: "https://www.youtube.com/watch?v=IGbzX44j5Wc"
  },
  {
    title: "Yemeni Sidr Honey",
    description:
      "Explore why Yemeni Sidr honey is one of the most respected and sought-after honeys in the world.",
    url: "https://www.youtube.com/watch?v=tcbn1cOOCQg"
  },
  {
    title: "The Bee Waggle Dance",
    description:
      "Learn how honey bees communicate food locations through one of nature's most fascinating dances.",
    url: "https://www.youtube.com/watch?v=12Q8FfyLLso"
  },
  {
  title: "How To Test Pure Honey",
  description:
    "Discover popular honey purity tests and learn which methods can help identify adulterated honey at home.",
  url: "https://www.youtube.com/watch?v=aey2vyV3vWc"
}
]
},
  "gift-packs": {
  eyebrow: "Corporate Gifts • Snack Gift Packs • Special Occasions",
  title: "Corporate Gifts & Snack Gift Packs South Africa",
  heroImage: "/website/Gifts Events/Corp Gift 1.jpg",
  description:
    "Discover corporate gifts and snack gift packs from The Snack Merchant, featuring premium nuts, dried fruit and treats for clients, employees, celebrations and special events. From appreciation boxes and festive hampers to custom event gifts, we offer thoughtful snack gifting options with nationwide delivery across South Africa.",
  worldIntro:
    "Gift giving has been part of human culture for thousands of years, from harvest celebrations and festivals to modern corporate appreciation and personal milestones.",
  learnMoreTitle: "Learn More About Gift Giving",

  items: [
    {
      title: "Corporate Gifts",
      image: "/website/Gifts Events/Corp Gift.jpg",
      description:
        "Professional gift packs designed for clients, employees and business appreciation."
    },
    {
      title: "Appreciation Boxes",
      image: "/website/Gifts Events/Appreciation.jpg",
      description:
        "Thoughtful gifts created to celebrate achievements, milestones and gratitude."
    },
    {
      title: "Father's Day Gifts",
      image: "/website/Gifts Events/Fathersday 2.jpg",
      description:
        "Curated snack gifts created for dads, fathers and family celebrations."
    },
    {
      title: "Festive Gift Packs",
      image: "/website/Gifts Events/XMas.jpg",
      description:
        "Seasonal gift collections perfect for festive occasions and year-end celebrations."
    },
    {
      title: "Special Event Gifts",
      image: "/website/Gifts Events/Special Event.jpg",
      description:
        "Custom gifting solutions for weddings, functions, launches and celebrations."
    },
    {
      title: "Premium Snack Hampers",
      image: "/website/Gifts Events/Gift 6.jpg",
      description:
        "Luxury combinations of nuts, dried fruit and treats presented in elegant packaging."
    }
  ],

  didYouKnow: [
    {
      stat: "Ancient Tradition",
      title: "Food As Gifts",
      text: "Food gifts have been part of celebrations for thousands of years, especially during harvests, weddings and festivals."
    },
    {
      stat: "Luxury History",
      title: "Nuts & Dried Fruit",
      text: "Before modern transport, nuts, dried fruit and spices were often considered premium gifts because they travelled well and lasted longer."
    },
    {
      stat: "Memorable",
      title: "Corporate Gifting",
      text: "Thoughtful food gifts are often remembered because they can be shared, enjoyed and associated with appreciation."
    }
  ],

  growingRegions: [
    {
      nut: "Omiyage Gifts",
      regions: ["Japan"]
    },
    {
      nut: "Festive Hampers",
      regions: ["Germany", "South Africa"]
    },
    {
      nut: "Dates & Hospitality",
      regions: ["UAE", "Saudi Arabia"]
    },
    {
      nut: "Harvest Gifts",
      regions: ["Turkey", "Greece"]
    },
    {
      nut: "Corporate Gifts",
      regions: ["USA", "United Kingdom"]
    }
  ],

  nutritionFacts: [
    {
      title: "Shareable",
      value: "Social Snacking",
      description:
        "Snack gifts are easy to share at offices, events, family tables and celebrations."
    },
    {
      title: "Longer Shelf Life",
      value: "Practical Gifting",
      description:
        "Nuts, dried fruit and packaged treats are popular gifts because they store better than many fresh foods."
    },
    {
      title: "Custom Mixes",
      value: "Personal Touch",
      description:
        "Gift packs can be tailored for sweet, savoury, healthy or premium preferences."
    },
    {
      title: "Presentation",
      value: "Gift Experience",
      description:
        "Packaging, colour and variety turn everyday snacks into memorable gifting experiences."
    }
  ],

  learnMore: [
  {
    title: "The Origins of Gift Giving",
    description:
      "Explore why people give gifts and how gifting became part of human relationships and culture.",
    url: "https://www.youtube.com/watch?v=kmLo3KveUMU"
  },
{
  title: "White Day In Japan",
  description:
    "Discover Japan's unique gift-giving tradition where gifts are exchanged one month after Valentine's Day.",
  url: "https://www.youtube.com/watch?v=0hZnv75E3PI"
},
  {
    title: "The History of Christmas Presents",
    description:
      "Learn how Christmas gift-giving traditions developed over time.",
    url: "https://www.youtube.com/watch?v=6lCYmPZRdO0"
  },
  {
    title: "The History of Father's Day",
    description:
      "Discover how Father's Day began and became a celebration of fathers and father figures.",
    url: "https://www.youtube.com/watch?v=uqZvIgNeUsI"
  }
]
},
};

const page = categoryContent[selectedCategoryPage];

    return (
    <div className="brand-website">
      <main className="brand-category-page">
        <button
          type="button"
          className="back-to-website-btn"
        onClick={() => {
  setSelectedCategoryPage(null);
  navigate("/");
  setTimeout(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }), 0);
}}
        >
          ← Back to Website
        </button>
{page.heroImage && (
  <div className="brand-category-hero-image">
    <img
  src={page.heroImage}
  alt={`${page.title} | The Snack Merchant South Africa`}
/>
  </div>
)}

<p className="brand-eyebrow">{page.eyebrow}</p>
<h1>{page.title}</h1>
<p>{page.description}</p>

       <h2 className="brand-category-section-title">
  Explore The Collection
</h2>

        <div className="brand-category-grid">
          {(page.items || []).map((item) => (
            <div className="brand-category-item" key={item.title}>
              <img
                src={item.image}
                alt={item.title}
                className="brand-category-image"
              />

              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </div>
          ))}
        </div>

        {page.didYouKnow && (
          <section className="brand-info-section">
            <h2>Did You Know?</h2>
            <div className="brand-fact-grid">
              {page.didYouKnow.map((fact) => (
                <div className="brand-fact-card" key={fact.title}>
                  <strong>{fact.stat}</strong>
                  <h3>{fact.title}</h3>
                  <p>{fact.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}

      {page.growingRegions && (
  <section className="brand-info-section brand-world-section">
        <h2>Around The World</h2>
    <p>
  {page.worldIntro}
</p>

    <div className="brand-region-card-grid">
      {page.growingRegions.map((row) => (
        <div className="brand-region-card" key={row.nut}>
          <h3>{row.nut}</h3>

          <div className="brand-region-tags">
          {row.regions.map((region) => {
  const flags = {
    USA: "https://flagcdn.com/w40/us.png",
    Spain: "https://flagcdn.com/w40/es.png",
    Australia: "https://flagcdn.com/w40/au.png",
    Vietnam: "https://flagcdn.com/w40/vn.png",
    India: "https://flagcdn.com/w40/in.png",
    Africa: "https://flagcdn.com/w40/za.png",
    "South Africa": "https://flagcdn.com/w40/za.png",
    Iran: "https://flagcdn.com/w40/ir.png",
    Turkey: "https://flagcdn.com/w40/tr.png",
    Mexico: "https://flagcdn.com/w40/mx.png",
    Thailand: "https://flagcdn.com/w40/th.png",
    Canada: "https://flagcdn.com/w40/ca.png",
    Egypt: "https://flagcdn.com/w40/eg.png",
    UAE: "https://flagcdn.com/w40/ae.png",
    "Saudi Arabia": "https://flagcdn.com/w40/sa.png",
    Mexico: "https://flagcdn.com/w40/mx.png",
    Argentina: "https://flagcdn.com/w40/ar.png",
    Bolivia: "https://flagcdn.com/w40/bo.png",

    Canada: "https://flagcdn.com/w40/ca.png",
    Russia: "https://flagcdn.com/w40/ru.png",
    China: "https://flagcdn.com/w40/cn.png",

    Ukraine: "https://flagcdn.com/w40/ua.png",

    Sudan: "https://flagcdn.com/w40/sd.png",
    Ethiopia: "https://flagcdn.com/w40/et.png",
    Ghana: "https://flagcdn.com/w40/gh.png",
    "Ivory Coast": "https://flagcdn.com/w40/ci.png",
    Ecuador: "https://flagcdn.com/w40/ec.png",

    Brazil: "https://flagcdn.com/w40/br.png",
    Madagascar: "https://flagcdn.com/w40/mg.png",
    Indonesia: "https://flagcdn.com/w40/id.png",
    Hungary: "https://flagcdn.com/w40/hu.png",
    Romania: "https://flagcdn.com/w40/ro.png",

    "New Zealand": "https://flagcdn.com/w40/nz.png",

    Yemen: "https://flagcdn.com/w40/ye.png",
    "Saudi Arabia": "https://flagcdn.com/w40/sa.png",

    Japan: "https://flagcdn.com/w40/jp.png",
    Germany: "https://flagcdn.com/w40/de.png",
    Greece: "https://flagcdn.com/w40/gr.png",
    "United Kingdom": "https://flagcdn.com/w40/gb.png",
  };

  return (
    <span key={region}>
      <img src={flags[region]} alt={`${region} flag`} />
      {region}
    </span>
  );
})}
          </div>
        </div>
      ))}
    </div>
  </section>
)}

        {page.nutritionFacts && (
  <section className="brand-info-section brand-nutrition-card">
    <h2>Nutrition Spotlight</h2>

    <div className="brand-nutrition-grid">
      {page.nutritionFacts.map((fact) => (
        <div className="brand-nutrition-item" key={fact.title}>
          <strong>{fact.value}</strong>
          <h3>{fact.title}</h3>
          <p>{fact.description}</p>
        </div>
      ))}
    </div>
  </section>
)}

 {page.learnMore && (
  <section className="brand-info-section">
    <h2>{page.learnMoreTitle || "Learn More"}</h2>

    <div className="brand-learn-grid">
      {page.learnMore.map((item) => {
        const videoId = item.url ? item.url.split("v=")[1] : "";

        return (
          <div className="brand-learn-card" key={item.title}>
            <div className="brand-learn-image-placeholder">
              {videoId ? (
                <img
                  src={`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`}
                  alt={item.title}
                  className="brand-learn-thumbnail"
                />
              ) : (
                <span>🎥</span>
              )}
            </div>

            <h3>{item.title}</h3>
            <p>{item.description}</p>

            <a
              href={item.url || "#"}
              target="_blank"
              rel="noreferrer"
              className={`brand-learn-btn ${!item.url ? "disabled" : ""}`}
              onClick={(e) => {
                if (!item.url) e.preventDefault();
              }}
            >
              Watch Video
            </a>
          </div>
        );
      })}
    </div>
  </section>
)}
     </main>

<div className="brand-floating-nav brand-category-floating-nav">
  <a href="#top">Top</a>
  <button
    type="button"
    onClick={() => {
  setSelectedCategoryPage(null);
  setShowShop(false);
  navigate("/");
  setTimeout(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }), 0);
}}
  >
    Back
  </button>
</div>

</div>
);
}
 if (NOVEMBER_CAMPAIGN_ACTIVE && showClearancePreview && !showShop) {
    return clearancePreviewContent();
  }
 if (showShop) {
    return (
      <div>
        <button
          type="button"
          className="back-to-website-btn"
          onClick={() => {
  setSelectedCategoryPage(null);
  setShowShop(false);
  window.history.pushState({}, "", "/");
  navigate("/", { replace: true });
  setTimeout(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }), 0);
}}
        >
          ← Back to Website
        </button>

        {renderShopContent()}
      </div>
    );
  }
  return (
    <div className="brand-website" id="top">
      <header className="brand-nav">
        <div className="brand-nav-logo">
          <img src="/snack-logo.png" alt="The Snack Merchant logo" />
          <div>
            <strong>The Snack Merchant</strong>
            <span>Artisan Nuts & Goodies</span>
          </div>
        </div>

        <nav className="brand-nav-links">
  <a href="#about">About</a>
  <a href="#products">Products</a>
  <a href="#markets">Markets</a>
  <a href="#reseller">Become a Reseller</a>
  <a href="#contact">Contact</a>

  {NOVEMBER_CAMPAIGN_ACTIVE && (
  <button
    type="button"
    onClick={() => {
      dismissClearanceWelcome();
      setShowShop(false);
      setShowClearancePreview(true);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }}
  >
    Shop the Specials
  </button>
)}

  <button
    type="button"
    onClick={() => {
      setShowShop(true);
navigate("/");
setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
    }}
  >
    Shop Online
  </button>
</nav>
      </header>
{NOVEMBER_CAMPAIGN_ACTIVE && showClearanceWelcome && (
  <div
  className="promotion-overlay"
  role="dialog"
  aria-modal="true"
  aria-label="November clearance promotion"
  onClick={dismissClearanceWelcome}
>
  <div className="promotion-modal" onClick={e => e.stopPropagation()}>
    <button
      type="button"
      className="promotion-close"
      aria-label="Close promotion"
      onClick={dismissClearanceWelcome}
    >
      ✕
    </button>

    <div className="promotion-info" style={{ padding: 28, textAlign: 'center' }}>
      <p style={{ fontWeight: 700, letterSpacing: 2 }}>THE SNACK MERCHANT</p>
      <h2>November Clearance — 30% OFF</h2>
      <p><strong>WHILE STOCKS LAST!</strong></p>
      <p>Best Before: 25 November 2026</p>

      <button
        type="button"
        className="promotion-shop"
        onClick={() => {
          dismissClearanceWelcome();
          setShowShop(false);
          setShowClearancePreview(true);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
      >
        Shop the Specials
      </button>
    </div>
  </div>
</div>
      )}
{false && (
  <div
    className="promotion-overlay"
    onClick={() => setShowPromotionPopup(false)}
  >
    <div
      className="promotion-modal"
      onClick={(e) => e.stopPropagation()}
    >
      <button
  className="promotion-close"
  onClick={(e) => {
  e.stopPropagation();

  const timestamp = Date.now().toString();

localStorage.setItem(
  `promotion-${PROMOTION_VERSION}`,
  timestamp
);

// Cookie fallback for mobile browsers
document.cookie =
  `promotion-${PROMOTION_VERSION}=${timestamp}; max-age=${7 * 24 * 60 * 60}; path=/; SameSite=Lax`;

setShowPromotionPopup(false);
}}
>
  ✕
</button>

      <video
  src="/website/christmas-in-july.mp4"
  className="promotion-image"
  autoPlay
  muted
  loop
  playsInline
  controls
preload="auto"
poster="/website/promotion.jpg"
  onClick={(e) => e.stopPropagation()}
/>
<div className="promotion-info">

  <h2>🎄 Christmas in July Market</h2>

  <p>📅 Saturday, 25 July 2026</p>

  <p>📍 Innesdale Sports Club</p>

  <button
    className="promotion-shop"
    onClick={() => {
      setShowPromotionPopup(false);
      setShowShop(true);
      navigate("/");
      setTimeout(() => {
        window.scrollTo({
          top: 0,
          behavior: "smooth",
        });
      }, 100);
    }}
  >
    🛒 Can't make the market? Shop Online
  </button>

</div>
      
    </div>
  </div>
)}
{showAdminPinModal && (
  <div className="snack-notification-overlay">
    <div className="snack-notification-box">
      <div className="snack-notification-header">
        THE SNACK MERCHANT
      </div>

      <form
        className="snack-notification-body"
        onSubmit={(e) => {
  e.preventDefault();
  if (!adminAuthBusy) {
    loginAdministrator(adminPinInput);
  }
}}
      >
        <h2>Admin Access</h2>

        <p>Enter your Admin PIN to continue.</p>

        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={adminPinInput}
          onChange={(e) => setAdminPinInput(e.target.value)}
          placeholder="Enter PIN"
          autoFocus
          required
          style={{
            width: "100%",
            padding: "12px",
            marginBottom: "24px",
            background: "#080808",
            color: "#fff",
            border: "1px solid #d4af37",
            borderRadius: "8px",
            textAlign: "center",
            fontSize: "18px",
            boxSizing: "border-box",
          }}
        />

        <div style={{ display: "flex", justifyContent: "center", gap: "12px" }}>
          <button
            type="button"
            className="snack-notification-button"
            onClick={() => {
              setShowAdminPinModal(false);
              setAdminPinInput("");
            }}
            style={{ background: "#333", color: "#fff" }}
          >
            Cancel
          </button>

          <button
            type="submit"
            className="snack-notification-button"
          >
            Confirm
          </button>
        </div>
      </form>
    </div>
  </div>
)}
<SnackNotification
  notification={notification}
  onClose={closeNotification}
/>
      <main>
      
        <section className="brand-hero">
  <picture>
  <source
    media="(max-width: 768px)"
    srcSet="/website/hero-banner-mobile.png"
  />
  <img
    src="/website/hero-banner.jpg"
    alt="The Snack Merchant premium snacks"
  />
</picture>

  <div className="hero-center-logo">
  <img src="/website/SMLogo.jpg" alt="The Snack Merchant logo" />
</div>
</section>

        <section className="brand-hero-cta">
  <p>Premium Nuts • Dried Fruit • Seeds • Snack Packs • Corporate Gifts • Hampers</p>
  <h1>Quality snacks for everyday orders, markets, offices and gifting.</h1>

  <div className="brand-actions center">
    <button
  type="button"
  onClick={() => {
   setShowShop(true);
navigate("/");
setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
  }}
>
      Shop Online
    </button>
   
  </div>
</section>


<section className="brand-why">
  <p className="brand-eyebrow">Why Choose Us</p>
  <h2>Premium snacks with convenience, quality and trust.</h2>

  <div className="brand-why-grid">
    <div className="brand-why-card">
            <h3>Premium Quality</h3>
      <p>Carefully selected nuts, dried fruit, seeds, treats and gourmet snacks.</p>
    </div>

    <div className="brand-why-card">
           <h3>Nationwide Delivery</h3>
      <p>PUDO locker delivery available across South Africa.</p>
    </div>

    <div className="brand-why-card">
            <h3>Markets & Events</h3>
      <p>Professional market presence for festivals, corporate events and gifting.</p>
    </div>

    <div className="brand-why-card">
            <h3>Trusted Distributor</h3>
      <p>Proud distributor for Crazy Nuts Snacks.</p>
    </div>
  </div>
</section>
<section className="brand-featured">
  <p className="brand-eyebrow">Featured Favourites</p>
  <h2>Our Best Sellers</h2>

 <div className="brand-featured-grid">
  <div className="brand-featured-card">
    <img src="/website/Yogurt Cashews.png" alt="Premium yoghurt coated cashews from The Snack Merchant" />
    <h3>Yoghurt Cashews</h3>
    <p>Creamy yoghurt-coated cashews and one of our most popular sweet treats.</p>
  </div>

  <div className="brand-featured-card">
    <img src="/website/Mixed Nuts.png" alt="Premium mixed nuts from The Snack Merchant South Africa" />
    <h3>Mixed Nuts</h3>
    <p>A premium nut blend for everyday snacking, sharing and gifting.</p>
  </div>

  <div className="brand-featured-card">
    <img src="/website/Sugar Fruit Cubes.png" alt="Colourful sugar fruit cubes from The Snack Merchant" />
    <h3>Sugar Fruit Cubes</h3>
    <p>Colourful fruit cubes, perfect for kids, parties, gifting and sweet snacking.</p>
  </div>

  <div className="brand-featured-card">
    <img src="/website/Cashew peri.jpg" alt="Peri-peri cashews from The Snack Merchant" />
    <h3>Peri-Peri Cashews</h3>
    <p>Premium cashews with a bold peri-peri kick for savoury snack lovers.</p>
  </div>
</div>

  <button
    type="button"
    className="brand-featured-btn"
    onClick={() => {
  setShowShop(true);
  navigate("/");
  setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
}}
  >
    View Full Product Range
  </button>
  
<section className="brand-gifts">
  <div className="brand-gifts-content">
    <p className="brand-eyebrow">Corporate Gifts & Bulk Orders</p>
    <h2>Gift-ready snack packs for teams, clients and events.</h2>
    <p>
      From client thank-you gifts to team snack packs and event hampers, we can
      prepare premium snack selections using nuts, dried fruit, honey and sweet
      treats.
    </p>

    <div className="brand-actions left">
           <button
  type="button"
  onClick={() => {
    setShowShop(true);
navigate("/");
setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
  }}
>
  Shop Online
</button>
    </div>
  </div>

  <div className="brand-gifts-gallery">
    <img src="/website/Corporate Gifts 1.jpg.png" alt="Corporate snack gift hamper by The Snack Merchant" />
    <img src="/website/Corporate Gifts 2.jpg.png" alt="Premium corporate gift box by The Snack Merchant" />
    <img src="/website/Corporate Gifts 3.jpg.png" alt="Luxury gourmet snack hamper by The Snack Merchant" />
  </div>
</section>

<section className="brand-trust">
  <p className="brand-eyebrow">WHY CUSTOMERS LOVE US</p>

  <h2>Quality, convenience and trusted service.</h2>

  <div className="brand-trust-grid">

    <div className="brand-trust-card">
      <h3>Premium Ingredients</h3>
      <p>
        Premium nuts, dried fruit, seeds and treats sourced from trusted suppliers.
      </p>
    </div>

    <div className="brand-trust-card">
      <h3>Freshly Packed</h3>
      <p>
        Carefully packed and quality checked before reaching our customers.
      </p>
    </div>

    <div className="brand-trust-card">
      <h3>Markets & Community</h3>
      <p>
        Serving customers online, at markets, festivals and community events across South Africa.
      </p>
    </div>

  </div>
</section>

</section>
       <section id="about" className="brand-section brand-about">
          <div>
            <p className="brand-eyebrow">About The Snack Merchant</p>
            <h2>Quality you can taste, from Centurion to your door.</h2>
            <p>
              The Snack Merchant is a Centurion-based snack business offering premium nuts,
              dried fruit, seeds, trail mixes, chocolate and yoghurt treats, savoury snacks,
              honey and curated gift packs.
            </p>
            <p>
              We proudly supply market customers, households, offices, events and gifting
              orders, with PUDO delivery available nationwide and collection requests in
              Centurion.
            </p>
            <p className="brand-note">Distributor for Crazy Nuts Snacks.</p>
          </div>

          <img src="/website/Snack Merchant Stand Front.jpg" alt="The Snack Merchant market stand" />
        </section>

        <section id="products" className="brand-section brand-products">
          <p className="brand-eyebrow">Product Range</p>
          <h2>Explore our premium snack range</h2>

          <div className="brand-product-grid">
            {productHighlights.map((item) => (
              <button
                type="button"
                key={item.title}
                className="brand-product-card"
onClick={() => {
  const pageMap = {
    "Premium Nuts": "premium-nuts",
    "Dried Fruit": "dried-fruit",
    "Seeds & Health Pantry": "seeds-health",
    "Chocolate & Yoghurt Treats": "chocolate-yoghurt",
    Honey: "honey",
    "Gift Packs & Events": "gift-packs"
  };

const targetPage = pageMap[item.title];

window.scrollTo({ top: 0, left: 0, behavior: "auto" });

setTimeout(() => {
  setSelectedCategoryPage(targetPage);
  navigate(`/${targetPage}`);
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}, 0);
}}
              >
                <img
                 src={item.image} alt={item.title} />
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </section>


<section id="markets" className="brand-events">
  <p className="brand-eyebrow">Markets & Events</p>
  <h2>
    Find The Snack Merchant at markets and community events.
  </h2>

  <h3 className="brand-events-subtitle">
    Upcoming Markets
  </h3>

  <div className="brand-events-grid">
    <div className="brand-event-card featured">
      <span>30–31 October 2026</span>
      <h3>Oppidorpfees</h3>
      <p>Bronkhorstspruit • Local festival and vendor market.</p>
    </div>

    <div className="brand-event-card">
      <span>25 November – 26 December 2026</span>
      <h3>The Festive Collection</h3>
      <p>Montecasino • Festive shopping and Christmas market.</p>
    </div>

    <div className="brand-event-card">
      <span>1–3 July 2027</span>
      <h3>Innibos</h3>
      <p>Community festival and market event.</p>
    </div>
  </div>

  <h3 className="brand-events-subtitle">
    Permanent Market Locations
  </h3>

  <div className="brand-events-grid">
    <div className="brand-event-card">
      <span>Permanent Location</span>
      <h3>HartMark – Chameleon Village</h3>
      <p>
        Hartbeespoortdam • Visit The Snack Merchant
        at our permanent market location.
      </p>
    </div>
  </div>

  <h3 className="brand-events-subtitle past">
    Recent Markets & Events
  </h3>

  <div className="brand-events-grid past-events">
    <div className="brand-event-card past">
      <span>10 October 2026</span>
      <h3>Oktoberfest</h3>
      <p>Randfontein • Festival and family market.</p>
    </div>

    <div className="brand-event-card past">
      <span>2–3 October 2026</span>
      <h3>NAMPO Alfa</h3>
      <p>Agricultural exhibition and market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>19 September 2026</span>
      <h3>CGSV Market Day</h3>
      <p>Community market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>4–5 September 2026</span>
      <h3>Die Krip Landboufees</h3>
      <p>Agricultural festival and community market.</p>
    </div>

    <div className="brand-event-card past">
      <span>29 August 2026</span>
      <h3>Pierre van Ryneveld Dorpsfees</h3>
      <p>Community market and festival day.</p>
    </div>

    <div className="brand-event-card past">
      <span>21–23 August 2026</span>
      <h3>Bakkie SUV Fees</h3>
      <p>Sondela • Outdoor and motoring festival.</p>
    </div>

    <div className="brand-event-card past">
      <span>14–16 August 2026</span>
      <h3>Outdoor Expo</h3>
      <p>Broederstroom • Outdoor expo and vendor event.</p>
    </div>

    <div className="brand-event-card past">
      <span>1 August 2026</span>
      <h3>Sionspoort Vleisfees</h3>
      <p>Randfontein • Community food and family festival.</p>
    </div>

    <div className="brand-event-card past">
      <span>25 July 2026</span>
      <h3>Innesdale Market</h3>
      <p>Community market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>18 July 2026</span>
      <h3>Busstop 7 Market</h3>
      <p>Weekend market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>11–12 July 2026</span>
      <h3>Busstop 7 Market</h3>
      <p>Weekend market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>3–4 July 2026</span>
      <h3>NG Raslouw Winter Market</h3>
      <p>Centurion • Winter market event.</p>
    </div>

    <div className="brand-event-card past">
      <span>27 June 2026</span>
      <h3>Inside Out Market</h3>
      <p>Centurion • Community market.</p>
    </div>

    <div className="brand-event-card past">
      <span>20–21 June 2026</span>
      <h3>Killarney Golf Club Winter Soiree</h3>
      <p>Johannesburg • Winter lifestyle market.</p>
    </div>

    <div className="brand-event-card past">
      <span>29–31 May 2026</span>
      <h3>Afridome Parys</h3>
      <p>Three-day exhibition and food festival.</p>
    </div>
  </div>
</section>

<section id="reseller" className="brand-contact-forms">
  <p className="brand-eyebrow">Reseller Programme</p>

  <h2>Become a Snack Merchant Reseller</h2>

  <p className="brand-contact-intro">
    Interested in stocking The Snack Merchant products in your business?
    Apply to join our reseller programme and become part of our growing
    network of approved resellers.
  </p>

  <p className="brand-contact-intro">
    Choose between our Wholesale and Consignment programmes. All applications
    are reviewed and subject to approval by The Snack Merchant.
  </p>
  <div className="reseller-existing-login">
  <p>Already an approved Snack Merchant reseller?</p>

  <a
    href="https://reseller.thesnackmerchant.co.za"
    target="_blank"
    rel="noopener noreferrer"
    className="reseller-login-btn"
  >
    Existing Reseller Login
  </a>
</div>
  <div className="brand-form-grid">
  <form
  className="brand-enquiry-form reseller-application-form"
  onSubmit={async (e) => {
    e.preventDefault();

    const form = e.currentTarget;
    const data = new FormData(form);

    try {
      await axios.post(
        "https://snack-merchant-reseller-app.onrender.com/reseller-applications",
        {
          business_name: data.get("businessName"),
          trading_name: data.get("tradingName"),
          company_registration: data.get("companyRegistration"),
          vat_number: data.get("vatNumber"),
          contact_person: data.get("contactPerson"),
          phone: data.get("phone"),
          email: data.get("email"),
          website: data.get("website"),
          programme: data.get("programme"),
          delivery_preference: data.get("deliveryPreference"),
          bank_name: "",
          account_holder: "",
          account_number: "",
          branch_code: "",
          account_type: "Cheque",
          business_address: data.get("businessAddress"),
          postal_address: data.get("postalAddress"),
        }
      );

      showNotification(
  "Thank you. Your reseller application has been submitted successfully and will be reviewed by The Snack Merchant.",
  "success",
  "Application Submitted"
);

      form.reset();
    } catch (error) {
      console.error("Reseller application error:", error);

      showNotification(
  "We were unable to submit your reseller application. Please try again or contact The Snack Merchant.",
  "error",
  "Application Failed"
);
    }
  }}
>
    <h3>Reseller Application</h3>

    <p>
      Complete the application below. Your application will be reviewed
      before reseller access is approved.
    </p>

    <input
      name="businessName"
      placeholder="Business name *"
      required
    />

    <input
      name="tradingName"
      placeholder="Trading name"
    />

    <input
      name="companyRegistration"
      placeholder="Company registration no."
    />

    <input
      name="vatNumber"
      placeholder="VAT number"
    />

    <input
      name="contactPerson"
      placeholder="Contact person *"
      required
    />

    <input
      name="email"
      type="email"
      placeholder="Email address *"
      required
    />

    <input
      name="phone"
      placeholder="Mobile number *"
      required
    />

    <input
      name="website"
      placeholder="Website"
    />
    <textarea
  name="businessAddress"
  placeholder="Business address *"
  rows="3"
  required
/>

<textarea
  name="postalAddress"
  placeholder="Postal address"
  rows="3"
/>

<select name="programme" defaultValue="Wholesale" required>
  <option value="Wholesale">Wholesale</option>
  <option value="Consignment">Consignment</option>
</select>

<select
  name="deliveryPreference"
  defaultValue="Courier Delivery"
  required
>
  <option value="Courier Delivery">
    Courier Delivery
  </option>

  <option value="Collection from The Snack Merchant">
    Collection from The Snack Merchant
  </option>

  <option value="Delivery by Supplier">
    Delivery by Supplier
  </option>
</select>

<button type="submit">
  Submit Reseller Application
</button>

</form>
</div>
</section>
  <section id="contact" className="brand-contact-forms">
  <p className="brand-eyebrow">Contact</p>
  <h2>Enquiries & Vendor Bookings</h2>
  <p className="brand-contact-intro">
    Send us a general enquiry or invite The Snack Merchant to exhibit at your
    market, festival, school, estate day or corporate event.
  </p>

  <div className="brand-form-grid">
    <form
      className="brand-enquiry-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const subject = "General Enquiry - The Snack Merchant";
        const body = `
General Enquiry

Name: ${data.get("name")}
Email: ${data.get("email")}
Cell: ${data.get("cell")}

Message:
${data.get("message")}
        `;
        window.location.href = `mailto:info@thesnackmerchant.co.za?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      }}
    >
      <h3>General Enquiry</h3>
      <p>For product questions, bulk orders, gifts, pricing or delivery.</p>

      <input name="name" placeholder="Your name" required />
      <input name="email" type="email" placeholder="Email address" required />
      <input name="cell" placeholder="Cell number" required />
      <textarea name="message" placeholder="How can we help?" rows="5" required />

      <button type="submit">Send General Enquiry</button>
    </form>

    <form
      className="brand-enquiry-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const subject = "Vendor Booking Enquiry - The Snack Merchant";
        const body = `
Vendor / Market Booking Enquiry

Contact Person: ${data.get("contactPerson")}
Organisation / Venue: ${data.get("venue")}
Event Name: ${data.get("eventName")}
Event Date: ${data.get("eventDate")}
Expected Visitors: ${data.get("visitors")}
Cell: ${data.get("bookingCell")}
Email: ${data.get("bookingEmail")}

Event Details:
${data.get("eventDetails")}
        `;
        window.location.href = `mailto:info@thesnackmerchant.co.za?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      }}
    >
      <h3>Book Us As A Vendor</h3>
      <p>For markets, festivals, schools, estates and corporate events.</p>

      <input name="contactPerson" placeholder="Contact person" required />
      <input name="venue" placeholder="Organisation / venue" required />
      <input name="eventName" placeholder="Event name" required />
      <input name="eventDate" type="date" required />
      <input name="visitors" placeholder="Expected visitors" />
      <input name="bookingCell" placeholder="Cell number" required />
      <input name="bookingEmail" type="email" placeholder="Email address" required />
      <textarea name="eventDetails" placeholder="Tell us about the event" rows="5" required />

      <button type="submit">Send Booking Enquiry</button>
    </form>
  </div>
</section>
<section className="brand-review-section">
  <h3>Love The Snack Merchant?</h3>
<p>
  We're a proudly South African small business and every Google Review
  helps more customers discover The Snack Merchant. If you've enjoyed
  our products or service, we'd be incredibly grateful if you could
  share your experience.
</p>

  <a
  href="https://g.page/r/CVj2UTky_KjDEAE/review"
  target="_blank"
  rel="noopener noreferrer"
  aria-label="Leave The Snack Merchant a Google Review"
  className="brand-review-button"
>
    Leave Your Google Review
  </a>
  <p className="review-small">
  Trusted by customers across South Africa • Thank you for supporting local business
</p>
</section>

<section className="brand-seo-section">
  <div className="brand-seo-content">

    <h2>Premium Nuts, Dried Fruit & Healthy Snacks in South Africa</h2>

    <p>
      The Snack Merchant is a proudly South African business based in Centurion,
      Gauteng, supplying premium nuts, dried fruit, seeds, gourmet snacks,
      healthy snack packs and corporate gifts throughout South Africa.
    </p>

    <p>
      Our range includes premium almonds, cashews, macadamias, pecans,
      pistachios, walnuts, hazelnuts, Brazil nuts, peanuts, trail mixes,
      pumpkin seeds, sunflower seeds, chia seeds, flaxseed, dried mango,
      dried apricots, cranberries, raisins, dates, fruit cubes, yoghurt-coated
      treats, honey and beautifully presented gift packs.
    </p>

    <p>
      Whether you're shopping for healthy everyday snacks, school snack packs,
      office treats, corporate gifting, market favourites or premium artisan
      products, The Snack Merchant offers quality products with nationwide
      delivery and convenient collection in Centurion.
    </p>

    <p>
      We proudly serve customers across Pretoria, Johannesburg, Gauteng and
      the rest of South Africa through our online store, local markets and
      festivals.
    </p>

  </div>
</section>

<footer className="brand-footer">
  <div>
    <strong>The Snack Merchant</strong>
    <span>Artisan Nuts & Goodies</span>
  </div>

  <p>
    Premium nuts, dried fruit, seeds, honey, treats and gift packs from Centurion, Gauteng.
  </p>

  <p>
    PUDO delivery nationwide • Centurion collection requests • Distributor for Crazy Nuts Snacks
  </p>

  <p>
    📧 info@thesnackmerchant.co.za
  </p>

  <p>
    📱 WhatsApp: 068 759 7884
  </p>

  <p>
    🌐 www.thesnackmerchant.co.za
  </p>
</footer>

</main>

<div className="brand-floating-nav">
  <a href="#top">Top</a>
  <a href="#about">About</a>
  <a href="#products">Products</a>
  <a href="#markets">Markets</a>
  <a href="#contact">Contact</a>
</div>

</div>
);
}

 return (
  <div className="app">
    {!isAdmin && <CustomerShopping
      hidden={legacyCheckout}
      productOptions={productOptions}
      productImages={productImages}
      categories={CUSTOMER_CATEGORIES}
      categoryFor={getCustomerCategory}
      basket={cart}
      deliveryTiers={DELIVERY_TIERS}
      testMode={ISOLATED_INTEGRATION}
      onWebsite={() => { setLegacyCheckout(false); setShowShop(false); navigate("/"); setTimeout(() => window.scrollTo(0, 0), 0); }}
      onAdmin={() => { setAdminPinInput(""); setShowAdminPinModal(true); }}
      details={{...customer,payment:paymentMethod}}
      setDetails={updater => {
        const next = updater({...customer,payment:paymentMethod});
        const {payment,...fields} = next;
        setCustomer(fields); setPaymentMethod(payment);
      }}
      onQuantity={changeCustomerQuantity}
      onCancel={cancelCurrentOrder}
      onComplete={submitCustomerCheckout}
      busy={checkoutBusy}
      recoveryEnabled={RECOVERY_ENABLED}
      recoveryState={recoveryState}
      recoveryMessage={recoveryMessage}
      onRecovery={checkRecoveredOrder}
      blocked={(RECOVERY_ENABLED && staleCheckout ? "Checkout changed in another tab. Refresh this page before continuing." : "") || checkoutBlocked || (RECOVERY_ENABLED && recoveryState.storageError ? "Saved checkout information could not be read. Contact us before placing an order." : "") || (RECOVERY_ENABLED && recoveryState.active && !recoveryRetry ? "A previous checkout needs to be checked before placing another order." : "") || (!basketReady ? "Loading current prices. Please wait or refresh if prices cannot be loaded." : "")}
      pendingReference={pendingReference}
      basketNotice={basketNotice}
      clearNotice={() => setBasketNotice("")}
      onAdd={(lines) => {
        if (RECOVERY_ENABLED && (staleCheckout || recoveryState.active)) {showNotification("Check the previous submitted order before changing its basket.","warning","Order recovery");return false;}
        if (!basketReady || submissionLock.current) { showNotification("Current prices are still loading. Please wait or refresh.", "warning", "Catalogue loading"); return false; }
        const byId = new Map(productOptions.map(item => [item.id, item]));
        const chosen = lines.map(line => ({ item: byId.get(line.id), qty: line.qty }));
        if (chosen.some(line => !line.item || !Number.isSafeInteger(line.qty) || line.qty < 1 || line.qty > 999)) {
          showNotification("One or more product options changed. Please select your products again.", "warning", "Review your selection");
          return false;
        }
        chosen.forEach(({item, qty}) => addToCart(item, qty));
        if (chosen.length > 1 || chosen.some(line => line.qty > 1)) {
          const count = chosen.reduce((sum, line) => sum + line.qty, 0);
          setCartToast(`${count} packs added to cart${chosen.some(line => line.item.stockStatus === "Available on Order") ? ". Some items Available on Order — estimated lead time 2–3 working days." : ""}`);
        }
      }}
    />}
    {(isAdmin || legacyCheckout) && <button
      type="button"
      className="back-to-website-btn"
      onClick={() => {
  setShowShop(false);
  navigate("/");
  setTimeout(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }), 0);
}}
    >
      ← Back to Website
    </button>}

    
{cartToast && (
  <div className="cart-toast" role="status">
    {cartToast.includes("Available on Order") ? (
      <>
        <div className="cart-toast-header">
          <span className="cart-toast-check">✓</span>
          <div>
            <strong>Added to Cart</strong>
            <div className="cart-toast-product">
              {cartToast.split(" added to cart")[0]}
            </div>
          </div>
        </div>

        <div className="cart-toast-order">
          <span className="cart-toast-clock">◷</span>
          <div>
            <strong>Available on Order</strong>
            <div>Estimated lead time: 2–3 working days</div>
          </div>
        </div>
      </>
    ) : (
      <div className="cart-toast-normal">{cartToast}</div>
    )}
  </div>
)}

{showOrderSuccess && (
  <div className="order-success-overlay">
    <div className="order-success-card">
     <h2>
  {ISOLATED_INTEGRATION ? "Test order completed ✅" : orderSuccessType === "payfast"
    ? "Payment confirmation pending"
    : orderSuccessType === "collection"
    ? "Collection Request Submitted ✅"
    : "Order Confirmed ✅"}
</h2>
        {ISOLATED_INTEGRATION ? (
  <><p>Simulation only — no real order, payment, email or stock movement.</p><p>Reference: {orderSuccessNumber}</p><p>{orderSuccessType === "collection" ? "Pending Stock Confirmation" : "Awaiting Payment"}</p></>
) : orderSuccessType === "payfast" ? (
  <>
    <p>Thank you. We still need to verify your payment.</p>

    <p className="order-success-note compact-popup">
      Your order will be prepared once payment has been confirmed. Please do not pay again until the existing payment has been checked.
    </p>

    <p className="order-success-note compact-popup">
      Questions? Contact us on WhatsApp 068 759 7884 or info@thesnackmerchant.co.za
    </p>
  </>
) : orderSuccessType === "collection" ? (
  <>
    <p>
      Thank you. Your collection request has been received.
    </p>

    <p className="order-success-note compact-popup">
      We will confirm local stock availability before requesting payment.
    </p>

    <p className="order-success-note compact-popup">
      Once stock is confirmed, you will receive payment instructions from The Snack Merchant.
    </p>

    <p className="order-success-note compact-popup">
      Questions? Contact us on WhatsApp 068 759 7884 or info@thesnackmerchant.co.za
    </p>
  </>
) : (
  <>
    <div className="eft-details compact-popup">
      <p><span>Bank</span><strong>{EFT_BANK}</strong></p>
      <p><span>Account</span><strong>{EFT_ACCOUNT_NAME}</strong></p>
      <p><span>Account No</span><strong>{EFT_ACCOUNT_NUMBER}</strong></p>
      <p><span>Branch</span><strong>{EFT_BRANCH_CODE}</strong></p>
      <p>
        <span>Reference</span>
        <strong>{orderSuccessNumber}</strong>
      </p>
    </div>

    <p className="order-success-note compact-popup">
      Please use your Order Number as payment reference.
    </p>

    <p className="order-success-note compact-popup">
      Send proof of payment via WhatsApp to 068 759 7884.
    </p>

    <p className="order-success-note compact-popup">
      Website: www.thesnackmerchant.co.za
    </p>
  </>
)}

      <button
        className="order-success-btn"
        onClick={() => {
          setShowOrderSuccess(false);
          resetCheckoutForm();
        }}
      >
        Done / Continue Shopping
      </button>
    </div>
  </div>
)}
{(isAdmin || legacyCheckout) && <>
{!isAdmin && (
  <a href="#cart" className="floating-cart">
    <span className="cart-icon">🛒</span>
    {cartItemCount > 0 && (
      <span className="cart-badge">
        {cartItemCount}
      </span>
    )}
  </a>
)}
 <div
  style={{
    position: "fixed",
    top: "15px",
    left: "15px",
    zIndex: 9999,
  }}
>
  <button
    onClick={() => {
      if (isAdmin) {
        logoutAdministrator();
      } else {
        setAdminPinInput("");
        setShowAdminPinModal(true);
      }
    }}
    style={{
      background: "#111",
      color: "#d4af37",
      border: "1px solid #d4af37",
      padding: "8px 16px",
      borderRadius: "10px",
      cursor: "pointer",
      fontWeight: "bold",
    }}
  >
    {isAdmin ? "Logout Admin" : "Admin"}
  </button>
</div>
      <header className="hero">
        <img
           src="/snack-logo.png"
           alt="The Snack Merchant Logo"
           className="logo"
        />

        <h1>THE SNACK MERCHANT</h1>
        <p className="tagline">Artisan Nuts • Dried Fruit • Gourmet Treats</p>
        <p className="subtagline">Quality you can taste</p>

        <div className="hero-buttons">
         
        </div>
      </header>

      {(!isAdmin || adminView === "products") && (
  <>
    <section className="intro">
      <h2>Premium Snacks Delivered</h2>
      <p>
        Browse our full catalog, choose your preferred size and quantity, then
        place your order securely through EFT or PayFast.
      </p>
    </section>

    <section id="search" className="search-box">
      <input
        type="text"
        placeholder="Search by product, CNL code, size or category..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
    </section>
  </>
)}

   {(!isAdmin || adminView === "products") && (
  <>
    <section className="filters">
     {CUSTOMER_CATEGORIES.map((cat) => (
        <button
          key={cat}
          onClick={() => setActiveCategory(cat)}
          className={activeCategory === cat ? "active" : ""}
        >
          {cat}
        </button>
      ))}
    </section>

    <section className="stock-filters">
      {[
        "All Stock",
        "In Stock",
        "Low Stock",
        "Available on Order",
        "Seasonal",
      ].map((status) => (
        <button
          key={status}
          onClick={() => setActiveStock(status)}
          className={activeStock === status ? "active" : ""}
        >
          {status}
        </button>
      ))}
    </section>
  </>
)}
      {isAdmin && (
  <div className="admin-nav-tabs">
    <button
      className={adminView === "products" ? "active-admin-tab" : ""}
      onClick={() => setAdminView("products")}
    >
      Product Admin
    </button>

    <button
      className={adminView === "orders" ? "active-admin-tab" : ""}
      onClick={() => setAdminView("orders")}
    >
      Orders Dashboard
    </button>
    <button
  type="button"
  className={adminView === "quotations" ? "active-admin-tab" : ""}
  onClick={() => setAdminView("quotations")}
>
  Quotations
</button>
  </div>
)}

{adminView === "products" && (
  <p className="product-count">
    Showing {groupedProducts.length} products
  </p>
)}
{/* The Snack Merchant - Quotations Management */}
{isAdmin && adminView === "quotations" && (
  <Quotations apiBaseUrl={API_BASE_URL} />
)}
   {isAdmin && adminView === "orders" && (
  <section className="orders-admin-panel" id="orders-dashboard">
    
<div className="orders-dashboard-header">
  <h2>Admin Orders Dashboard</h2>

  <div
    className="orders-dashboard-actions"
    style={{
      display: "flex",
      alignItems: "center",
      gap: "10px",
      flexWrap: "wrap",
    }}
  >
    <button type="button" onClick={loadOrders}>
      Refresh Orders
    </button>

    <button
      type="button"
      onClick={() => setShowManualOrderForm(true)}
    >
      + Manual Order
    </button>
  </div>
</div>

{showManualOrderForm && (
  <div className="manual-order-form">
    <div className="manual-order-form-header">
      <h3>Create Manual Order</h3>
      <span>Manual / Corporate Order</span>
    </div>

    {/* CUSTOMER DETAILS */}
    <div className="manual-customer-grid">
    <div>
  <label>Invoice Number</label>
  <input
    type="text"
    value={manualOrder.order_number}
    placeholder="Leave blank for new invoice"
    onChange={(e) =>
      setManualOrder({
        ...manualOrder,
        order_number: e.target.value,
      })
    }
  />
</div>
      <div>
        <label>Customer Name</label>
        <input
          type="text"
          value={manualOrder.customer_name}
          onChange={(e) =>
            setManualOrder({
              ...manualOrder,
              customer_name: e.target.value,
            })
          }
        />
      </div>

      <div>
        <label>Customer Phone</label>
        <input
          type="text"
          value={manualOrder.customer_phone}
          onChange={(e) =>
            setManualOrder({
              ...manualOrder,
              customer_phone: e.target.value,
            })
          }
        />
      </div>

      <div>
        <label>Customer Email</label>
        <input
          type="email"
          value={manualOrder.customer_email}
          onChange={(e) =>
            setManualOrder({
              ...manualOrder,
              customer_email: e.target.value,
            })
          }
        />
      </div>

      <div>
        <label>Customer VAT Number (optional)</label>
        <input
          type="text"
          value={manualOrder.customer_vat_number}
          onChange={(e) =>
            setManualOrder({
              ...manualOrder,
              customer_vat_number: e.target.value,
            })
          }
        />
      </div>
    </div>

    {/* ORDER ITEMS */}
    <div className="manual-order-items">
      <div className="manual-items-header">
        <h4>Order Items</h4>

        <button
          type="button"
          className="manual-add-btn"
          onClick={() =>
            setManualOrder({
              ...manualOrder,
              items: [
                ...manualOrder.items,
                {
                  name: "",
                  size: "",
                  qty: 1,
                  price: "",
                },
              ],
            })
          }
        >
          + Add Item
        </button>
      </div>

      <div className="manual-items-column-headings">
        <span>Product / Description</span>
        <span>Size / Option</span>
        <span>Qty</span>
        <span>Unit Price (R)</span>
        <span>Line Total</span>
        <span></span>
      </div>

      {manualOrder.items.map((item, index) => (
        <div className="manual-order-item-row" key={index}>
          <input
            type="text"
            value={item.name}
            placeholder="Corporate Gift Pack"
            onChange={(e) => {
              const items = [...manualOrder.items];
              items[index] = {
                ...items[index],
                name: e.target.value,
              };

              setManualOrder({
                ...manualOrder,
                items,
              });
            }}
          />

          <input
            type="text"
            value={item.size}
            placeholder="Standard"
            onChange={(e) => {
              const items = [...manualOrder.items];
              items[index] = {
                ...items[index],
                size: e.target.value,
              };

              setManualOrder({
                ...manualOrder,
                items,
              });
            }}
          />

          <input
            type="number"
            min="1"
            value={item.qty}
            onChange={(e) => {
              const items = [...manualOrder.items];
              items[index] = {
                ...items[index],
                qty: e.target.value,
              };

              setManualOrder({
                ...manualOrder,
                items,
              });
            }}
          />

          <input
            type="number"
            min="0"
            step="0.01"
            value={item.price}
            placeholder="0.00"
            onChange={(e) => {
              const items = [...manualOrder.items];
              items[index] = {
                ...items[index],
                price: e.target.value,
              };

              setManualOrder({
                ...manualOrder,
                items,
              });
            }}
          />

          <div className="manual-row-total">
            R
            {(
              Number(item.qty || 0) *
              Number(item.price || 0)
            ).toFixed(2)}
          </div>

          <div>
            {manualOrder.items.length > 1 && (
              <button
                type="button"
                className="manual-remove-btn"
                onClick={() => {
                  const items = manualOrder.items.filter(
                    (_, itemIndex) => itemIndex !== index
                  );

                  setManualOrder({
                    ...manualOrder,
                    items,
                  });
                }}
              >
                ×
              </button>
            )}
          </div>
        </div>
      ))}
    </div>

    {/* TOTAL + ACTIONS */}
    <div className="manual-order-footer">
      <div className="manual-order-total">
        <span>Order Total</span>
        <strong>
          R
          {manualOrder.items
            .reduce(
              (total, item) =>
                total +
                Number(item.qty || 0) *
                  Number(item.price || 0),
              0
            )
            .toFixed(2)}
        </strong>
      </div>

      <div className="manual-order-actions">
       <button
  type="button"
  className="manual-cancel-btn"
  onClick={() => {
    setManualOrder({
      order_number: "",
      customer_name: "",
      customer_phone: "",
      customer_email: "",
      customer_vat_number: "",
      items: [
        {
          name: "",
          size: "",
          qty: 1,
          price: "",
        },
      ],
    });

    setShowManualOrderForm(false);
  }}
>
  Cancel
</button>

        <button
          type="button"
          className="manual-generate-btn"
          onClick={() => {
            if (!manualOrder.customer_name.trim()) {
              showNotification(
  "Please enter the customer's name before generating the invoice.",
  "warning",
  "Customer Name Required"
);
              return;
            }

            if (
              manualOrder.items.length === 0 ||
              manualOrder.items.some(
                (item) =>
                  !item.name.trim() ||
                  Number(item.qty) <= 0 ||
                  Number(item.price) < 0
              )
            ) {
              showNotification(
  "Please complete all order items, including quantities and prices.",
  "warning",
  "Incomplete Order Items"
);
              return;
            }

            const totalAmount = manualOrder.items.reduce(
              (total, item) =>
                total +
                Number(item.qty || 0) *
                  Number(item.price || 0),
              0
            );

           const manualInvoiceOrder = {
  order_number: manualOrder.order_number,order_number:
  manualOrder.order_number.trim() || `MAN-${Date.now()}`,
  created_at: new Date().toISOString(),

              customer_name: manualOrder.customer_name,
              customer_phone: manualOrder.customer_phone,
              customer_email: manualOrder.customer_email,
              customer_vat_number:
                manualOrder.customer_vat_number,

              order_type: "Manual Order",
              order_status: "New Order",
              payment_status: "Unpaid",

              items: manualOrder.items.map((item) => ({
                name: item.name,
                size: item.size || "-",
                qty: Number(item.qty),
                price: Number(item.price),
              })),

              delivery_fee: 0,
              total_amount: totalAmount,
            };

            generateInvoicePDF(manualInvoiceOrder);
          }}
        >
          Generate Pro Forma Invoice
        </button>
        <button
  type="button"
  className="manual-generate-btn"
  onClick={() => {
    if (!manualOrder.customer_name.trim()) {
      showNotification(
  "Please enter the customer's name before generating the invoice.",
  "warning",
  "Customer Name Required"
);
      return;
    }

    if (
      manualOrder.items.length === 0 ||
      manualOrder.items.some(
        (item) =>
          !item.name.trim() ||
          Number(item.qty) <= 0 ||
          Number(item.price) < 0
      )
    ) {
      showNotification(
  "Please complete all order items, including quantities and prices.",
  "warning",
  "Incomplete Order Items"
);
      return;
    }

    const totalAmount = manualOrder.items.reduce(
      (total, item) =>
        total +
        Number(item.qty || 0) * Number(item.price || 0),
      0
    );

   const manualPaidOrder = {
  order_number:
  manualOrder.order_number.trim() || `MAN-${Date.now()}`,
  created_at: new Date().toISOString(),

      customer_name: manualOrder.customer_name,
      customer_phone: manualOrder.customer_phone,
      customer_email: manualOrder.customer_email,
      customer_vat_number: manualOrder.customer_vat_number,

      order_type: "Manual Order",
      order_status: "Paid",
      payment_status: "Paid",

      items: manualOrder.items.map((item) => ({
        name: item.name,
        size: item.size || "-",
        qty: Number(item.qty),
        price: Number(item.price),
      })),

      delivery_fee: 0,
      total_amount: totalAmount,
    };

    generateInvoicePDF(manualPaidOrder);
  }}
>
  Generate Paid Invoice / Receipt
</button>
      </div>
    </div>
  </div>
)}

<div className="admin-metrics-grid">
  <div
  className={`admin-metric-card ${orderDashboardFilter === "all" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("all")}
>
    <span>👆 Total Orders</span>
    <strong>
      {
        orders.filter(
          (order) => normalizeOrderStatus(order.order_status) !== "Cancelled"
        ).length
      }
    </strong>
  </div>

  <div className="admin-metric-card">
    <span>Total Sales</span>
    <strong>
      R{
        orders
          .filter((order) =>
            ["Paid", "Collected / Dispatched", "Closed"].includes(
              normalizeOrderStatus(order.order_status)
            )
          )
          .reduce((sum, order) => sum + Number(order.total_amount || 0), 0)
      }
    </strong>
  </div>

  <div
  className={`admin-metric-card ${orderDashboardFilter === "pending" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("pending")}
>
 <span>👆 Pending Payment / Stock Confirmation</span>
  <strong>
    {
      orders.filter(
        (order) =>
          ["New Order", "Pending Stock Confirmation", "Awaiting Payment"].includes(
            normalizeOrderStatus(order.order_status)
          ) &&
          normalizeOrderStatus(order.order_status) !== "Cancelled"
      ).length
    }
  </strong>
</div>

<div
  className={`admin-metric-card ${orderDashboardFilter === "paid" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("paid")}
>
  <span>👆 Paid Orders</span>
  <strong>
    {
      orders.filter(
        (order) =>
          normalizeOrderStatus(order.order_status) === "Paid" &&
          normalizeOrderStatus(order.order_status) !== "Cancelled"
      ).length
    }
  </strong>
</div>

<div
  className={`admin-metric-card ${orderDashboardFilter === "collection" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("collection")}
>
  <span>👆 Collection Orders</span>
  <strong>
    {
      orders.filter(
        (order) =>
          order.order_type === "Collection" &&
          normalizeOrderStatus(order.order_status) !== "Cancelled"
      ).length
    }
  </strong>
</div>

<div
  className={`admin-metric-card ${orderDashboardFilter === "pudo" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("pudo")}
>
  <span>👆 PUDO Orders</span>
  <strong>
    {
      orders.filter(
        (order) =>
          order.order_type === "Delivery" &&
          normalizeOrderStatus(order.order_status) !== "Cancelled"
      ).length
    }
  </strong>
</div>

<div
  className={`admin-metric-card ${orderDashboardFilter === "cancelled" ? "active" : ""}`}
  onClick={() => setOrderDashboardFilter("cancelled")}
>
  <span>👆 Cancelled Orders</span>
  <strong>
    {
      orders.filter(
        (order) =>
          normalizeOrderStatus(order.order_status) === "Cancelled"
      ).length
    }
  </strong>
</div>

<div className="admin-metric-card">
  <span>Average Order Value</span>
  <strong>
    R{
      orders.filter(
        (order) =>
          normalizeOrderStatus(order.order_status) !== "Cancelled"
      ).length > 0
        ? Math.round(
            orders
              .filter(
                (order) =>
                  normalizeOrderStatus(order.order_status) !== "Cancelled"
              )
              .reduce(
                (sum, order) => sum + Number(order.total_amount || 0),
                0
              ) /
              orders.filter(
                (order) =>
                  normalizeOrderStatus(order.order_status) !== "Cancelled"
              ).length
          )
        : 0
    }
  </strong>
</div>

</div>
<div className="top-products-card">
  <h3>Top Selling Products</h3>

  {Object.entries(
    orders
      .filter((order) => normalizeOrderStatus(order.order_status) !== "Cancelled")
      .reduce((acc, order) => {
        (order.items || []).forEach((item) => {
          const key = `${item.name} (${item.size})`;
          acc[key] = (acc[key] || 0) + Number(item.qty || 0);
        });
        return acc;
      }, {})
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([product, qty]) => (
      <div className="top-product-row" key={product}>
        <span>{product}</span>
        <strong>{qty} sold</strong>
      </div>
    ))}
</div>
<div className="top-products-card">
  <h3>Low Stock Alerts</h3>

  {filteredProducts
    .filter((product) => product.stock_status === "Low Stock")
    .slice(0, 8)
    .map((product) => (
      <div className="top-product-row" key={product.id}>
        <span>
          {product.code} — {product.name}
        </span>

        <strong style={{ color: "#ff4d4f" }}>
          Low Stock
        </strong>
      </div>
    ))}

  {filteredProducts.filter(
    (product) => product.stock_status === "Low Stock"
  ).length === 0 && (
    <p style={{ color: "#999" }}>
      No low stock products currently
    </p>
  )}
</div>
<div className="dashboard-filter-summary">
  <span>
    Viewing:{" "}
    {orderDashboardFilter === "all"
      ? "All Active Orders"
      : orderDashboardFilter === "pending"
      ? "Pending Payment / Stock Confirmation"
      : orderDashboardFilter === "paid"
      ? "Paid Orders"
      : orderDashboardFilter === "collection"
      ? "Collection Orders"
      : orderDashboardFilter === "pudo"
      ? "PUDO Orders"
      : orderDashboardFilter === "cancelled"
      ? "Cancelled Orders"
      : "All Active Orders"}{" "}
    ({getDashboardOrders().length})
  </span>

  {orderDashboardFilter !== "all" && (
    <button
      className="clear-dashboard-filter-btn"
      onClick={() => setOrderDashboardFilter("all")}
    >
      Show All Orders
    </button>
  )}
</div>
    {getDashboardOrders().length === 0 ? (
      <p className="no-orders">No orders yet</p>
    ) : (
      <div className="admin-order-cards">
  {getDashboardOrders().map((order) => (
    <div key={order.id} className="admin-order-card">
      <div className="admin-order-card-header">
        <div>
          <h3>{order.order_number} {order.is_clearance && <span style={{color:'#d4af37',fontSize:12}}>NOVEMBER CLEARANCE</span>}</h3>
          <p>{new Date(order.created_at).toLocaleString()}</p>
        </div>

        <strong>R{order.total_amount}</strong>
      </div>

      <div className="admin-order-grid">
        <p><span>Customer</span>{order.customer_name}</p>
        <p><span>Phone</span>{order.customer_phone}</p>
        <p><span>Email</span>{order.customer_email || "Not provided"}</p>
        <p><span>Type</span>{order.order_type}</p>
        <p><span>Method</span>{order.payment_method || "-"}</p>
        <p>
  <span>Payment Status</span>
  <strong>
    {order.payment_status || "Unknown"}
  </strong>
</p>

<p>
  <span>Stock Sync Status</span>
  <strong
    style={{
      color:
        order.stock_sync_status === "PROCESSED"
          ? "#15803d"
          : order.stock_sync_status === "SYNC_FAILED"
          ? "#dc2626"
          : "#ca8a04",
    }}
  >
   {order.stock_sync_status || "Not tracked"}
  </strong>
</p>
        {order.is_clearance && <p><span>Reservation</span>{order.clearance_reservation_status || 'Unknown'}</p>}
       <p>
  <span>Delivery Fee</span>
  {order.order_type === "Collection"
    ? "N/A"
    : `R${order.delivery_fee || 0}`}
</p>
      </div>

      <div className="admin-order-actions">

        <select
          className={`status-select order-${normalizeOrderStatus(order.order_status)
  .toLowerCase()
  .replace(/[\/\s]+/g, "-")}`}
          value={
  normalizeOrderStatus(order.order_status) === "Paid" &&
  order.payment_status !== "Paid" &&
  String(order.payment_method || "").trim().toUpperCase().startsWith("EFT")
    ? "Awaiting Payment"
    : normalizeOrderStatus(order.order_status)
}
          disabled={Boolean(
  String(order.order_number || "").startsWith("SM-CL-") &&
  (clearanceAdminBusy || ["Expired", "Cancelled"].includes(order.order_status))
)}
          style={{
  backgroundColor:
    normalizeOrderStatus(order.order_status) === "Pending Stock Confirmation"
      ? "#b45309"
      : normalizeOrderStatus(order.order_status) === "Collection Approved"
      ? "#1d4ed8"
      : normalizeOrderStatus(order.order_status) === "Converted to PUDO Delivery"
      ? "#7e22ce"
      : normalizeOrderStatus(order.order_status) === "Awaiting Payment"
      ? "#ca8a04"
      : normalizeOrderStatus(order.order_status) === "Paid"
      ? "#15803d"
      : normalizeOrderStatus(order.order_status) === "Ready for Collection"
      ? "#0f766e"
      : normalizeOrderStatus(order.order_status) === "Dispatched"
      ? "#1e3a8a"
      : normalizeOrderStatus(order.order_status) === "Closed"
      ? "#166534"
      : normalizeOrderStatus(order.order_status) === "Cancelled"
      ? "#991b1b"
      : "#111",
  color: "#fff",
  borderColor: "#d9a928",
}}
         onChange={async (e) => {
  const newOrderStatus = e.target.value;

  try {
  const isEFT = String(order.payment_method || "")
  .trim()
  .toUpperCase()
  .startsWith("EFT");

const confirmingPayment =
  newOrderStatus === "Paid" &&
  order.payment_status !== "Paid";

if (confirmingPayment && !isEFT) {
  throw new Error(
    "PayFast payments must be verified through PayFast."
  );
}

const isSeparateSpecial =
  String(order.order_number || "").startsWith("SM-CL-");

const confirmEFT = confirmingPayment && !isSeparateSpecial;
const confirmSpecialEFT = confirmingPayment && isSeparateSpecial;

const response = confirmSpecialEFT
  ? await axios.post(
      `${API_BASE_URL}/clearance-orders/${order.id}/reconcile`,
      { action: "CONFIRMED" },
      { withCredentials: true }
    )
  : await axios.patch(
      confirmEFT
        ? `${API_BASE_URL}/orders/${order.id}/status`
        : `${API_BASE_URL}/orders/${order.id}/admin-status`,
      confirmEFT
        ? { paymentStatus: "Paid", orderStatus: "Paid" }
        : { orderStatus: newOrderStatus },
      { withCredentials: true }
    );

   if (response.data?.success !== true) {
  throw new Error("Order update was not confirmed.");
}

if (
  !confirmSpecialEFT &&
  response.data?.order?.order_status !== newOrderStatus
) {
  throw new Error("Order status update was not confirmed.");
}
if (
  (confirmEFT || confirmSpecialEFT) &&
  response.data?.stockSync?.success !== true
) {
  await loadOrders();

  throw new Error(
    response.data?.stockSync?.error ||
    "Payment was updated, but the Stock Control sale was not confirmed. Check Stock Sync Status before retrying."
  );
}
    await loadOrders();

    showNotification(
      `Order ${order.order_number} successfully updated to ${newOrderStatus}.`,
      "success",
      "Order Status Updated"
    );
  } catch (err) {
    showNotification(
      err.response?.data?.error ||
        err.message ||
        "Could not update order status.",
      "error",
      "Order Update Failed"
    );
  }
}}
        >
         <option style={{ backgroundColor: "#111", color: "#fff" }}>
  New Order
</option>

<option style={{ backgroundColor: "#b45309", color: "#fff" }}>
  Pending Stock Confirmation
</option>

<option style={{ backgroundColor: "#1d4ed8", color: "#fff" }}>
  Collection Approved
</option>

<option style={{ backgroundColor: "#7e22ce", color: "#fff" }}>
  Converted to PUDO Delivery
</option>

<option style={{ backgroundColor: "#ca8a04", color: "#fff" }}>
  Awaiting Payment
</option>

<option style={{ backgroundColor: "#15803d", color: "#fff" }}>
  Paid
</option>

<option style={{ backgroundColor: "#0f766e", color: "#fff" }}>
  Ready for Collection
</option>

<option style={{ backgroundColor: "#1e3a8a", color: "#fff" }}>
  Dispatched
</option>

<option style={{ backgroundColor: "#166534", color: "#fff" }}>
  Closed
</option>

<option style={{ backgroundColor: "#991b1b", color: "#fff" }}>
  Cancelled
</option>
         </select>

        <button
          className="view-items-btn"
          onClick={() =>
            setExpandedOrderId(expandedOrderId === order.id ? null : order.id)
          }
        >
          {expandedOrderId === order.id ? "Hide Items" : "View Items"}
        </button>
        <button
  className="copy-confirmation-btn"
  onClick={() => {
    navigator.clipboard.writeText(buildCustomerConfirmationMessage(order));
    showNotification(
  "Customer update copied successfully.",
  "success",
  "Customer Update Copied"
);
  }}
>
  Copy Customer Update
</button>

<button
  className="copy-confirmation-btn"
  onClick={() => generateInvoicePDF(order)}
>
  Download Invoice
</button>

{normalizeOrderStatus(order.order_status) === "Paid" && (
  <button
    className="copy-confirmation-btn"
    onClick={() => generateReceiptPDF(order)}
  >
    Download Receipt
  </button>
)}


{![
  "Paid",
  "Ready for Collection",
  "Dispatched",
  "Collected / Dispatched",
  "Closed",
  "Cancelled",
  "Payment Failed",
].includes(normalizeOrderStatus(order.order_status)) && (
  <button
    className="copy-confirmation-btn"
    onClick={() => generatePayFastLinkForOrder(order)}
  >
    Generate PayFast Link
  </button>
)}
  
</div>

      {expandedOrderId === order.id && (
        <div className="admin-order-items">
          <h4>Ordered Items</h4>

          {order.items?.map((item, index) => (
            <div key={index} className="admin-order-item">
              <span>{item.code}</span>
              <strong>{item.name}</strong>
              <span>{item.size}</span>
              <span>x {item.qty}</span>
              <span>R{(Number(item.price || 0) * Number(item.qty || 0)).toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  ))}
</div>
    )}
  </section>
)}
            {(!isAdmin || adminView === "products") && (
        <main
          id="products"
          className={isAdmin ? "products admin-products-grid" : "products"}
        >
        {groupedProducts.map((product) => (
          <div
            className={`card ${isAdmin ? "admin-product-card" : ""}`}
            key={product.code}
          >
            <div className="product-image-box">
              {productImages[product.code] ? (
                <img
                  src={productImages[product.code]}
                  alt={product.name}
                  className="product-image"
                  onClick={() =>
                    setSelectedImage({
                      src: productImages[product.code],
                      alt: product.name,
                    })
                  }
                />
              ) : (
                <div className="image-placeholder">No photo yet</div>
              )}

              {isAdmin && (
                <div className="stock-admin">
                  <label className="upload-label">
                    Add Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files[0];

                        if (file) {
                          uploadProductImage(product.code, file);
                        }
                      }}
                    />
                  </label>

                  <label>Overall Stock Status</label>

                  <select
                    value={productStock[product.code] || "In Stock"}
                    onChange={async (e) => {
                      const newStatus = e.target.value;

                      setProductStock({
                        ...productStock,
                        [product.code]: newStatus,
                      });

                      try {
                        await axios.post(`${API_BASE_URL}/product-stock`, {
                          productCode: product.code,
                          stockStatus: newStatus,
                        }, { withCredentials: true });
                      } catch (err) {
                        console.error("Failed to save stock:", err);
                      }
                    }}
                  >
                    <option>In Stock</option>
                    <option>Low Stock</option>
                    <option>Available on Order</option>
                    <option>Seasonal</option>
                  </select>
                </div>
              )}
            </div>

            <div className="badge">{product.code}</div>

            <h3>{product.name}</h3>

            <p className="category">{product.category}</p>
            <p className="description">{product.desc}</p>

            {isAdmin ? (
              <div className="admin-variant-panel">
                <div className="admin-variant-header">
                  <span>Size</span>
                  <span>Wholesale</span>
                  <span>Selling</span>
                  <span>Status</span>
                </div>

                {product.variants.filter((variant, index, variants) =>
                  variants.findIndex((item) => item.size === variant.size) === index
                ).map((variant) => {
                  const key = getPricingKey(variant.code, variant.size);

                  const wholesaleValue =
                    productPricing[key] ??
                    supplierWholesalePrices[key] ??
                    variant.wholesalePrice ??
                    0;

                  const sellingPrice = calculateSellingPrice(
                    Number(wholesaleValue || 0)
                  );

                  const variantStockStatus =
                    productStock[key] ??
                    productStock[variant.code] ??
                    "In Stock";

                  return (
                    <div className="admin-variant-row" key={variant.id}>
                      <strong>{variant.size}</strong>

                      <input
                        className="admin-variant-input"
                        type="number"
                        step="0.01"
                        value={wholesaleValue}
                        onChange={async (e) => {
                          const newWholesale = Number(e.target.value);

                          setProductPricing({
                            ...productPricing,
                            [key]: newWholesale,
                          });

                          try {
                            await axios.post(`${API_BASE_URL}/product-pricing`, {
                              key,
                              wholesalePrice: newWholesale,
                            }, { withCredentials: true });
                          } catch (err) {
                            console.error("Failed to save pricing:", err);
                          }
                        }}
                      />

                      <span>R{sellingPrice}</span>

                      <select
                        value={variantStockStatus}
                        onChange={async (e) => {
                          const newStatus = e.target.value;

                          setProductStock({
                            ...productStock,
                            [key]: newStatus,
                          });

                          try {
                            await axios.post(`${API_BASE_URL}/product-stock`, {
                              productCode: key,
                              stockStatus: newStatus,
                            }, { withCredentials: true });
                          } catch (err) {
                            console.error("Failed to save stock:", err);
                          }
                        }}
                      >
                        <option>In Stock</option>
                        <option>Low Stock</option>
                        <option>Available on Order</option>
                        <option>Seasonal</option>
                      </select>
                    </div>
                  );
                })}
              </div>
          ) : (
  <div className="variant-list">
    {CUSTOMER_PRODUCT_OPTIONS[product.code] && (
      <div className="product-option-selector">
        <label className="product-option-label">
          {CUSTOMER_PRODUCT_OPTIONS[product.code].label}
        </label>

        <div className="product-option-radios" role="group" aria-label={CUSTOMER_PRODUCT_OPTIONS[product.code].label}>
          {CUSTOMER_PRODUCT_OPTIONS[product.code].options.map((option) => (
            <label className="product-option-radio" key={option}>
              <input
                type="checkbox"
                name={`product-option-${product.code}`}
                value={option}
                checked={(selectedProductOptions[product.code] ?? [CUSTOMER_PRODUCT_OPTIONS[product.code].options[0]]).includes(option)}
                onChange={() => setSelectedProductOptions(current => {
                  const choices = current[product.code] ?? [CUSTOMER_PRODUCT_OPTIONS[product.code].options[0]];
                  return { ...current, [product.code]: choices.includes(option) ? choices.filter(value => value !== option) : [...choices, option] };
                })}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
      </div>
    )}

    {product.variants.filter((variant, index, all) => all.findIndex(item => item.size === variant.size) === index).map(variant => {
      const config = CUSTOMER_PRODUCT_OPTIONS[product.code];
      const choices = config ? (selectedProductOptions[product.code] ?? [config.options[0]]) : [null];
      const chosen = choices.map(option => {
        const item = product.variants.find(candidate => candidate.size === variant.size && (candidate.option || null) === option);
        if (!item) return null;
        const special = getCatalogueSpecial(product.code, option, item.size);
        return { item, special, option, price: special ? Number(special.promotional_price) : item.price };
      });
      const valid = choices.length > 0 && chosen.every(entry => entry !== null);
      return (
        <button type="button" key={variant.id} className="variant-row" disabled={!valid}
          onClick={() => {
            if (!valid) return;
            chosen.forEach(({item, special}) => {
              addToCart(special ? { ...item, id: `clearance-${special.id}`, name: special.product_name || item.name,
                size: special.pack_size || item.size, price: Number(special.promotional_price), originalPrice: Number(special.retail_price),
                clearanceProductId: Number(special.id), stock_variant_id: special.stock_variant_id,
                promotionCode: "NOV2026-30", isNovemberSpecial: true } : item);
            });
            if (chosen.length > 1) setCartToast(`${chosen.length} packs added to cart${chosen.some(({item,special}) => !special && item.stockStatus === "Available on Order") ? ". Some flavours available on order — estimated lead time 2–3 working days." : ""}`);
          }}>
          <span>{variant.size}</span>
          <span style={{textAlign:"right"}}>
            {valid ? chosen.length > 1 ? <><strong>R{chosen.reduce((sum, entry) => sum + Number(entry.price), 0).toFixed(2)}</strong><small style={{display:"block"}}>{chosen.length} packs total</small>{chosen.map(entry => <small key={entry.option} style={{display:"block"}}>{entry.option}: R{Number(entry.price).toFixed(2)}{entry.special ? " · November Special" : ""}{entry.item.stockStatus === "Available on Order" && !entry.special ? " · Available on Order" : ""}</small>)}</> : <>{chosen[0].special && <span style={{textDecoration:"line-through",opacity:0.65,marginRight:8}}>R{chosen[0].item.price}</span>}<strong>R{chosen[0].price}</strong>{chosen[0].special && <small style={{display:"block"}}>30% OFF · November Special</small>}</> : <small>{choices.length ? "Selection unavailable for this size" : "Select flavour(s)"}</small>}
          </span>
        </button>
      );
    })}
              </div>
            )}
          </div>
        ))}
      </main>
            )}
      

      {(!isAdmin || adminView === "products") && (
<section id="cart" className="cart">
        {!isAdmin && legacyCheckout && <button type="button" onClick={() => { setLegacyCheckout(false); requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, shoppingScroll))); }} style={{marginBottom:16,padding:"10px 18px",border:"1px solid #d4af37",background:"#151515",color:"#d4af37",borderRadius:8,cursor:"pointer"}}>← Continue shopping in new catalogue</button>}
        <h2>Your Cart</h2>
        {cart.length > 0 && (
  <button
    className="cancel-order-btn"
    onClick={cancelCurrentOrder}
  >
    Cancel Order
  </button>
)}

        {cart.length === 0 ? (
          <p className="empty">Your cart is empty.</p>
        ) : (
          <>
            {cart.map((item) => (
              <div className="cart-item" key={item.id}>
                <div>
                  <strong>
                    {item.code} — {item.name}
                  </strong>
                                    <p>
                    {item.size} • R{item.price} each
                  </p>

                  {!item.isNovemberSpecial &&
                    item.stockStatus === "Available on Order" && (
                      <p
  style={{
    fontSize: "13px",
    marginTop: "4px",
    color: "#0077CC",
    fontWeight: 600,
  }}
>
                        Available on Order — estimated lead time 2–3 working days.
                      </p>
                    )}
                </div>

                <div className="cart-actions">
                  <span>R{item.price * item.qty}</span>

                  <div className="qty-controls">
                    <button onClick={() => decreaseQty(item.id)}>-</button>
                    <strong>{item.qty}</strong>
                    <button onClick={() => increaseQty(item.id)}>+</button>
                  </div>

                  <button onClick={() => removeFromCart(item.id)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
            {customer.orderType === "Delivery" && (
  <div className="delivery-preview-box">
    {customer.orderType === "Delivery" && (
  <div className="delivery-preview-box">
    <strong>PUDO Delivery</strong>
    <p>Total order weight: {cartWeightKg.toFixed(2)} kg</p>
    <p>Delivery fee for this order: R{deliveryFee}</p>
  </div>
)}

    <div className="delivery-preview-rates">
      <span>0–5kg: R69</span>
      <span>5–10kg: R119</span>
      <span>10–15kg: R179</span>
      <span>15–20kg: R249</span>
    </div>
  </div>
)}
            <div className="cart-total">
              <strong>Total</strong>
              <strong>R{total}</strong>
            </div>

           
          </>
        )}
      </section>
)}
      
    {(!isAdmin || adminView === "products") && (
<>
<nav className="floating-side-nav">
  <a href="#products">
    <span className="nav-icon">🌰</span>
    <span>Products</span>
  </a>

  <a href="#search">
    <span className="nav-icon">🔍</span>
    <span>Search</span>
  </a>

  <a href="#cart">
    <span className="nav-icon">🛒</span>
    <span>Cart</span>
  </a>

  <a href="#checkout">
    <span className="nav-icon">💳</span>
    <span>Checkout</span>
  </a>

  <button
    type="button"
    onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
  >
    <span className="nav-icon">🔝</span>
    <span>Top</span>
  </button>
</nav>

<section id="checkout" className="checkout">
        <h2>Checkout Details</h2>
        <div className="checkout-process-notice">
  <h3>⚠️ Important Order Process Notice</h3>

  <p>
    Please read before placing your order.
  </p>

  <ul>
    <li>Centurion Collection requests are subject to local stock availability.</li>
    <li>If local stock is unavailable, orders may be converted to PUDO Locker Delivery.</li>
    <li>PUDO Delivery orders require payment before dispatch.</li>
    <li>Your Order Number must be used as your payment reference.</li>
  </ul>
</div>

        <div className="checkout-grid">
          <input
            type="text"
            placeholder="Your name"
            value={customer.name}
            onChange={(e) =>
              setCustomer({ ...customer, name: e.target.value })
            }
          />

          <input
            type="tel"
            placeholder="Your phone number"
            value={customer.phone}
            onChange={(e) =>
              setCustomer({ ...customer, phone: e.target.value })
            }
          />
          <textarea
  className="email-textarea"
  placeholder="Email address (optional — recommended for payment confirmation)"
  value={customer.email}
  onChange={(e) =>
    setCustomer({ ...customer, email: e.target.value })
  }
/>
<p className="checkout-helper-label">
  Select Delivery Method
</p>
          <select
            value={customer.orderType}
            onChange={(e) => {
  const selectedOrderType = e.target.value;

  setCustomer({
    ...customer,
    orderType: selectedOrderType,
    address:
      selectedOrderType === "Delivery"
        ? customer.address
        : "",
  });

  if (selectedOrderType === "Collection") {
    setPaymentMethod("Pay After Confirmation");
  } else {
    setPaymentMethod("EFT / Proof of Payment");
  }
}}
          >
            <option value="Collection">
  Centurion Collection Request
</option>

<option value="Delivery">
  PUDO Locker Delivery
</option>
          </select>
<p className="checkout-helper-label">
  Select Payment Method
</p>

<select
  value={paymentMethod}       
  onChange={(e) => setPaymentMethod(e.target.value)}
>
  {customer.orderType === "Collection" ? (
  <option value="Pay After Confirmation">
    Pay After Stock Confirmation
  </option>
) : (
  <>
    <option value="EFT / Proof of Payment">
      EFT / Proof of Payment
    </option>
    <option value="Pay Online">
      Pay Online with PayFast
    </option>
  </>
)}
</select>
          {customer.orderType === "Delivery" && (
            <input
              type="text"
              placeholder="Delivery address"
              value={customer.address}
              onChange={(e) =>
                setCustomer({ ...customer, address: e.target.value })
              }
            />
          )}

          <textarea
            placeholder="Order notes / special instructions"
            value={customer.notes}
            onChange={(e) =>
              setCustomer({ ...customer, notes: e.target.value })
            }
          />
        </div>

 <button
  className="checkout-btn"
  onClick={() => {
    if (!validateOrderDetails()) return;
    setShowOrderConfirm(true);
  }}
>
  Checkout
</button>

      </section>

{customer.orderType === "Delivery" &&
  paymentMethod === "EFT / Proof of Payment" && (
  <div className="eft-static-box">
  <h3>EFT Banking Details</h3>
  <p><strong>Bank:</strong> {EFT_BANK}</p>
  <p><strong>Account Name:</strong> {EFT_ACCOUNT_NAME}</p>
  <p><strong>Account Number:</strong> {EFT_ACCOUNT_NUMBER}</p>
  <p><strong>Branch Code:</strong> {EFT_BRANCH_CODE}</p>
  <div className="eft-reference-box">
  <span className="eft-reference-label">Reference:</span>
  <span className="eft-reference-text">
    Use your Order Number as the payment reference. Your Order Number will be provided after checkout.
  </span>
</div>
  <p className="eft-static-note">
    For EFT orders, please send proof of payment via WhatsApp after payment.
  </p>
</div>)}
<div className="app-link-box">
  
  <img
  src="/qr-code_snack_merchant.png"
  alt="Scan to open The Snack Merchant app"
  className="footer-qr-code"
/>
  <p>Open Store Directly:</p>

  <a
    href="https://snack-merchant-app.vercel.app/"
    target="_blank"
    rel="noopener noreferrer"
  >
    www.thesnackmerchant.co.za
    </a>
</div>
</>
)}

<footer>
  <p>The Snack Merchant</p>
  <p>WhatsApp: 068 759 7884</p>
  <p>Email: info@thesnackmerchant.co.za</p>
  <p>Website: www.thesnackmerchant.co.za</p>
</footer>
</>}

{showOrderConfirm && (
  <div
    className="order-confirm-modal"
    onClick={() => setShowOrderConfirm(false)}
  >
    <div
      className="order-confirm-content"
      onClick={(e) => e.stopPropagation()}
    >
      <h2>
  {customer.orderType === "Collection"
    ? "Review Collection Request"
    : "Review My Order"}
</h2>

      <div className="confirm-customer-details">
        <p><strong>Name:</strong> {customer.name}</p>
        <p><strong>Phone:</strong> {customer.phone}</p>
        <p>
  <strong>Order Type:</strong>{" "}
  {customer.orderType === "Collection"
    ? "Centurion Collection Request"
    : "PUDO Locker Delivery"}
</p>
        <p>
  <strong>Payment Status:</strong>{" "}
  {customer.orderType === "Collection"
    ? "Payment after stock confirmation"
    : paymentMethod}
</p>

        {customer.orderType === "Delivery" && (
          <p><strong>Address:</strong> {customer.address}</p>
        )}

        {customer.notes && (
          <p><strong>Notes:</strong> {customer.notes}</p>
        )}
      </div>

      <div className="confirm-order-items">
        {cart.map((item, index) => (
          <div key={index} className="confirm-order-row">
                        <span>
              {item.name} ({item.size})

              {!item.isNovemberSpecial &&
                item.stockStatus === "Available on Order" && (
                  <small
  style={{
    display: "block",
    fontSize: "13px",
    marginTop: "4px",
    color: "#0077CC",
    fontWeight: 600,
  }}
>
  Available on Order — estimated lead time 2–3 working days.
</small>
                )}
            </span>

            <span>
              x {item.qty}
            </span>

            <span>
              R{item.price * item.qty}
            </span>
          </div>
        ))}
      </div>

       {customer.orderType === "Delivery" && (
  <div className="delivery-info-box">
    <h4>PUDO Delivery Fees</h4>
    <p>Delivery is calculated automatically based on total order weight.</p>
    <ul>
      <li>Up to 5kg: R69</li>
      <li>5kg – 10kg: R119</li>
      <li>10kg – 15kg: R179</li>
      <li>15kg – 20kg: R249</li>
    </ul>
  </div>
)} 

      <div className="cart-summary">
  <p>Products Total: R{productTotal}</p>

  {customer.orderType === "Delivery" && (
    <>
      <p>Delivery Weight: {cartWeightKg.toFixed(2)} kg</p>
      <p>Delivery Fee: R{deliveryFee}</p>
    </>
  )}

  <h3>Total: R{total}</h3>
</div>

      <div className="confirm-buttons">
        <button
          className="cancel-confirm-btn"
          onClick={() => setShowOrderConfirm(false)}
        >
          Back to Checkout
        </button>
        <button
  className="cancel-order-btn"
  onClick={cancelCurrentOrder}
>
  Cancel Order
</button>

        {paymentMethod === "EFT / Proof of Payment" && (
  <button
    className="confirm-send-btn"
    onClick={() => {
      setShowOrderConfirm(false);
      submitEftOrder();
    }}
  >
    {customer.orderType === "Collection"
  ? "Submit Collection Request"
  : "Proceed With Order"}
  </button>
)}

{customer.orderType === "Delivery" &&
  paymentMethod === "Pay Online" && (
  <button
    className="confirm-payfast-btn"
    onClick={() => {
      setShowOrderConfirm(false);
      payWithPayFast();
    }}
  >
    Place Order & Pay with PayFast
  </button>
)}
      </div>
    </div>
  </div>
)}
      {showAdminPinModal && (
        <div className="snack-notification-overlay">
          <div className="snack-notification-box">
            <div className="snack-notification-header">
              THE SNACK MERCHANT
            </div>

            <form
              className="snack-notification-body"
              onSubmit={(e) => {
  e.preventDefault();
  if (!adminAuthBusy) {
    loginAdministrator(adminPinInput);
  }
}}
            >
              <h2>Admin Access</h2>
              <p>Enter your Admin PIN to continue.</p>

              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={adminPinInput}
                onChange={(e) => setAdminPinInput(e.target.value)}
                placeholder="Enter PIN"
                autoFocus
                required
                style={{
                  width: "100%",
                  padding: "12px",
                  marginBottom: "24px",
                  background: "#080808",
                  color: "#fff",
                  border: "1px solid #d4af37",
                  borderRadius: "8px",
                  textAlign: "center",
                  fontSize: "18px",
                  boxSizing: "border-box",
                }}
              />

              <div style={{ display: "flex", justifyContent: "center", gap: "12px" }}>
                <button
                  type="button"
                  className="snack-notification-button"
                  onClick={() => {
                    setShowAdminPinModal(false);
                    setAdminPinInput("");
                  }}
                  style={{ background: "#333", color: "#fff" }}
                >
                  Cancel
                </button>

                <button type="submit" className="snack-notification-button">
                  Confirm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SnackNotification
        notification={notification}
        onClose={closeNotification}
      />
      {selectedImage && (
  <div className="image-modal" onClick={() => setSelectedImage(null)}>
    <div className="image-modal-content">
      <button
        className="image-modal-close"
        onClick={() => setSelectedImage(null)}
      >
        ×
      </button>

      <img src={selectedImage.src} alt={selectedImage.alt} />
      <p>{selectedImage.alt}</p>
    </div>
  </div>
)}
    </div>
  );
}
