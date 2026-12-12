import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDb9Ma2PNEyBikYnXwpUMKNiXThm7vHrp8",
  authDomain: "erxuanyi-3ffc5.firebaseapp.com",
  projectId: "erxuanyi-3ffc5",
  storageBucket: "erxuanyi-3ffc5.firebasestorage.app",
  messagingSenderId: "120448197321",
  appId: "1:120448197321:web:f13aa598523f1a2268a318"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app)