const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDLZvHBKtOTnDKn46ZPfCCWJHMbftczAOo",
  authDomain: "officedeskapp.firebaseapp.com",
  databaseURL: "https://officedeskapp-default-rtdb.firebaseio.com",
  projectId: "officedeskapp",
  storageBucket: "officedeskapp.firebasestorage.app",
  messagingSenderId: "621180390637",
  appId: "1:621180390637:web:aaa35c34fdc033b520d0e4",
  measurementId: "G-YJW9XN1WKN"
};

if (!firebase.apps.length) {
  firebase.initializeApp(FIREBASE_CONFIG);
}

const db = firebase.firestore();
