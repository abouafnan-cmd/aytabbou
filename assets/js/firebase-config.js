// استدعاء مكتبات Firebase
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import {
  getFirestore, collection, addDoc, getDocs, getDoc, setDoc, query, where, deleteDoc, doc, updateDoc
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyA0vuu9Wi3ubo-jHsJXXxTdjyVqIyNyF_Q",
  authDomain: "arabic-edu-platform.firebaseapp.com",
  projectId: "arabic-edu-platform",
  storageBucket: "arabic-edu-platform.firebasestorage.app",
  messagingSenderId: "202627398120",
  appId: "1:202627398120:web:e354b0f442fea205354c5d"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const storage = getStorage(app);

// تصدير جميع الأدوات اللازمة للوحدات البرمجية الجديدة
export {
  db, auth, signInWithEmailAndPassword, onAuthStateChanged, signOut,
  storage, ref, uploadBytes, getDownloadURL,
  collection, addDoc, getDocs, getDoc, setDoc, query, where, deleteDoc, doc, updateDoc
};