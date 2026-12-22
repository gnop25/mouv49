import { useCallback, useEffect, useRef, useState } from 'react';
import {
  User,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  indexedDBLocalPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  sanitizeFirestoreId,
} from '../lib/firebase';
import { CityId, ThemeMode } from '../types';
import { collectLocalStateForCloudMerge, IS_PRO_LOCAL_KEY } from '../utils/localFirstMerge';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface UserUiPrefs {
  is2D?: boolean;
  pitch?: number;
  tftTheme?: 'night' | 'contrast' | 'led';
  splashSoundEnabled?: boolean;
  modeFilter?: 'all' | 'tram' | 'bus';
  themeMode?: ThemeMode;
}

export interface CloudUserPrefs {
  preferredCity?: CityId;
  preferredCommune?: string;
  isPro?: boolean;
  uiPrefs?: UserUiPrefs;
}

export interface CloudFavoriteItem {
  id: string;
  cityId: CityId;
  type: 'line' | 'stop' | 'trip';
  title: string;
  subtitle: string;
  routeId?: string;
  stopId?: string;
  color?: string;
  textColor?: string;
}

const GUEST_STORAGE_KEY = 'mouv49_guest_mode';
const GUEST_CHOSEN_KEY = 'mouv49_guest_chosen_v1';
const HAD_SESSION_KEY = 'mouv49_had_session_v1';
const SYNC_DEBOUNCE_MS = 1200;

function sanitizeUiPrefs(raw: unknown): UserUiPrefs | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const out: UserUiPrefs = {};
  if (typeof src.is2D === 'boolean') out.is2D = src.is2D;
  if (typeof src.pitch === 'number' && Number.isFinite(src.pitch)) {
    out.pitch = Math.max(0, Math.min(75, Math.round(src.pitch)));
  }
  if (src.tftTheme === 'night' || src.tftTheme === 'contrast' || src.tftTheme === 'led') {
    out.tftTheme = src.tftTheme;
  }
  if (typeof src.splashSoundEnabled === 'boolean') out.splashSoundEnabled = src.splashSoundEnabled;
  if (src.modeFilter === 'all' || src.modeFilter === 'tram' || src.modeFilter === 'bus') {
    out.modeFilter = src.modeFilter;
  }
  if (src.themeMode === 'auto' || src.themeMode === 'light' || src.themeMode === 'dark') {
    out.themeMode = src.themeMode;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isNetworkError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as Error)?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'auth/network-request-failed' ||
    msg.includes('offline') ||
    msg.includes('network')
  );
}

function mapAuthErrorToFrench(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Connexion annulée.';
    case 'auth/popup-blocked':
      return 'La fenêtre de connexion a été bloquée par votre navigateur. Autorisez les popups et réessayez.';
    case 'auth/operation-not-allowed':
      return 'Ce mode de connexion doit être activé dans Firebase Console (Authentication → Sign-in method).';
    case 'auth/unauthorized-domain':
      return 'Domaine non autorisé dans Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/invalid-email':
      return 'Adresse e-mail invalide.';
    case 'auth/missing-email':
      return 'Veuillez saisir votre adresse e-mail.';
    case 'auth/user-disabled':
      return 'Ce compte a été désactivé.';
    case 'auth/user-not-found':
      return 'Aucun compte trouvé avec cette adresse e-mail.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail ou mot de passe incorrect.';
    case 'auth/email-already-in-use':
      return 'Un compte existe déjà avec cette adresse e-mail.';
    case 'auth/weak-password':
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    case 'auth/missing-password':
      return 'Veuillez saisir un mot de passe.';
    case 'auth/invalid-phone-number':
      return 'Numéro invalide. Utilisez le format international (ex. +33612345678).';
    case 'auth/missing-phone-number':
      return 'Saisissez un numéro de téléphone valide.';
    case 'auth/invalid-verification-code':
      return 'Code SMS invalide. Vérifiez les 6 chiffres saisis.';
    case 'auth/code-expired':
      return 'Code SMS expiré. Demandez un nouveau code.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives. Patientez quelques instants avant de réessayer.';
    case 'auth/network-request-failed':
      return 'Connexion réseau indisponible. Vos données locales restent conservées.';
    default:
      return (err as Error)?.message || 'Erreur lors de l’authentification.';
  }
}

async function ensureCapacitorPersistence(): Promise<void> {
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {}
  }
}

export function useAuth(cityId: CityId) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [guestChosen, setGuestChosen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUEST_CHOSEN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isGuest, setIsGuest] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(GUEST_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [cloudFavorites, setCloudFavorites] = useState<CloudFavoriteItem[]>([]);
  const [cloudPrefs, setCloudPrefs] = useState<CloudUserPrefs | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [mergedCount, setMergedCount] = useState<number>(0);

  const hydratedUidRef = useRef<string | null>(null);
  const explicitSignOutRef = useRef(false);
  const pendingPrefsRef = useRef<Partial<CloudUserPrefs>>({});
  const saveTimerRef = useRef<number | null>(null);
  const cityIdRef = useRef<CityId>(cityId);
  cityIdRef.current = cityId;

  useEffect(() => {
    void ensureCapacitorPersistence();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        explicitSignOutRef.current = false;
        setSessionExpired(false);
        setIsGuest(false);
        try {
          localStorage.setItem(GUEST_STORAGE_KEY, 'false');
          localStorage.setItem(HAD_SESSION_KEY, 'true');
        } catch {}
      } else {
        let hadSession = false;
        try {
          hadSession = localStorage.getItem(HAD_SESSION_KEY) === 'true';
        } catch {}
        if (hadSession && !explicitSignOutRef.current) {
          // Session truly vanished (revoked/expired) while online — prompt softly without losing local data
          setSessionExpired(true);
        }
        hydratedUidRef.current = null;
        setIsGuest(true);
        setCloudFavorites([]);
        setCloudPrefs(null);
        setProfileReady(false);
        setSyncStatus('idle');
        setSyncError(null);
        setMergedCount(0);
      }
    });
    return () => unsub();
  }, []);

  // Track browser online/offline transitions without logging user out
  useEffect(() => {
    const onOffline = () => {
      if (user) setSyncStatus('offline');
    };
    const onOnline = () => {
      if (user && syncStatus === 'offline') setSyncStatus('synced');
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [user, syncStatus]);

  // Local-first non-destructive hydration + immediate merge on sign-in / sign-up
  useEffect(() => {
    if (!authReady || !user) return;
    if (hydratedUidRef.current === user.uid) return;
    hydratedUidRef.current = user.uid;

    let active = true;
    const currentUser = user;
    const authUid = currentUser.uid;
    const uid = sanitizeFirestoreId(authUid);
    const userDocRef = doc(db, 'users', uid);

    async function hydrateAndMergeLocalFirst() {
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      setSyncError(null);
      const localSnap = collectLocalStateForCloudMerge(cityIdRef.current);

      try {
        const snap = await getDoc(userDocRef);
        if (!active) return;

        const displayName = (
          currentUser.displayName ||
          currentUser.email?.split('@')[0] ||
          currentUser.phoneNumber ||
          'Voyageur Mouv49'
        ).slice(0, 80);
        const providerId = (currentUser.providerData?.[0]?.providerId || 'firebase').slice(0, 40);

        let finalPrefs: CloudUserPrefs;

        if (!snap.exists()) {
          const cleanUi = sanitizeUiPrefs(localSnap.uiPrefs);
          const payload: Record<string, unknown> = {
            uid,
            displayName,
            providerId,
            preferredCity: localSnap.preferredCity || cityIdRef.current,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (localSnap.preferredCommune) payload.preferredCommune = localSnap.preferredCommune;
          if (localSnap.isPro === true) payload.isPro = true;
          if (cleanUi) payload.uiPrefs = cleanUi;
          if (currentUser.email) payload.email = currentUser.email.slice(0, 160);
          if (currentUser.phoneNumber) payload.phoneNumber = currentUser.phoneNumber.slice(0, 24);
          if (currentUser.photoURL) payload.photoURL = currentUser.photoURL.slice(0, 512);

          await setDoc(userDocRef, payload);
          finalPrefs = {
            preferredCity: (localSnap.preferredCity || cityIdRef.current) as CityId,
            preferredCommune: localSnap.preferredCommune,
            isPro: localSnap.isPro === true ? true : undefined,
            uiPrefs: cleanUi,
          };
        } else {
          const data = snap.data();
          const cloudUi = sanitizeUiPrefs(data?.uiPrefs) || {};
          // Local-first merge: preserve cloud values, fill missing ones from local offline edits
          const mergedUi = sanitizeUiPrefs({ ...(localSnap.uiPrefs || {}), ...cloudUi });
          const mergedCommune =
            typeof data?.preferredCommune === 'string' && data.preferredCommune.trim()
              ? data.preferredCommune
              : localSnap.preferredCommune;
          const mergedIsPro = data?.isPro === true || localSnap.isPro === true ? true : undefined;

          if (mergedIsPro === true) {
            try { localStorage.setItem(IS_PRO_LOCAL_KEY, 'true'); } catch {}
          }

          const patch: Record<string, unknown> = {};
          if (!data?.preferredCommune && localSnap.preferredCommune) {
            patch.preferredCommune = localSnap.preferredCommune;
          }
          if (data?.isPro !== true && localSnap.isPro === true) {
            patch.isPro = true;
          }
          if (mergedUi && Object.keys(cloudUi).length < Object.keys(mergedUi).length) {
            patch.uiPrefs = mergedUi;
          }
          if (Object.keys(patch).length > 0) {
            patch.updatedAt = serverTimestamp();
            await updateDoc(userDocRef, patch).catch(() => {});
          }

          finalPrefs = {
            preferredCity: (data?.preferredCity as CityId | undefined) || localSnap.preferredCity,
            preferredCommune: mergedCommune,
            isPro: mergedIsPro,
            uiPrefs: mergedUi,
          };
        }

        // Merge ALL local express favorites & Mes Trajets across cities into Firestore without duplicating
        let uploadedCount = 0;
        if (localSnap.favorites.length > 0) {
          const existingFavsSnap = await getDocs(
            query(
              collection(db, 'users', uid, 'favorites'),
              where('ownerId', '==', authUid),
              limit(120)
            )
          ).catch(() => null);

          const existingKeys = new Set<string>();
          existingFavsSnap?.forEach((d) => {
            const data = d.data();
            const key = `${data.cityId}::${data.type}::${String(data.routeId || data.stopId || data.title || '').toLowerCase()}`;
            existingKeys.add(key);
          });

          const toMerge = localSnap.favorites.filter((lf) => {
            const key = `${lf.cityId}::${lf.type}::${String(lf.routeId || lf.stopId || lf.title).toLowerCase()}`;
            return !existingKeys.has(key);
          });

          for (const lf of toMerge.slice(0, 20)) {
            const favId = sanitizeFirestoreId(lf.id);
            const favRef = doc(db, 'users', uid, 'favorites', favId);
            const favPayload: Record<string, unknown> = {
              id: favId,
              ownerId: authUid,
              cityId: lf.cityId,
              type: lf.type,
              title: lf.title.slice(0, 120),
              subtitle: (lf.subtitle || '').slice(0, 200),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (lf.routeId) favPayload.routeId = lf.routeId.slice(0, 128);
            if (lf.stopId) favPayload.stopId = lf.stopId.slice(0, 128);
            if (lf.color) favPayload.color = lf.color.slice(0, 16);
            if (lf.textColor) favPayload.textColor = lf.textColor.slice(0, 16);
            try {
              const check = await getDoc(favRef);
              if (!check.exists()) {
                await setDoc(favRef, favPayload);
                uploadedCount += 1;
              }
            } catch {
              // continue merging remaining favorites safely
            }
          }
        }

        if (active) {
          setCloudPrefs(finalPrefs);
          setMergedCount(uploadedCount);
          setSyncStatus('synced');
          setProfileReady(true);
        }
      } catch (err) {
        if (!active) return;
        if (isNetworkError(err)) {
          setSyncStatus('offline');
          setSyncError('Mode hors ligne : vos données locales restent disponibles.');
        } else {
          setSyncStatus('error');
          setSyncError('Synchronisation du profil temporairement indisponible.');
        }
        console.warn('[Auth] Hydratation profil Firestore:', err);
        setProfileReady(true);
      }
    }

    void hydrateAndMergeLocalFirst();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  // Debounced preference writer (saves city, commune, uiPrefs without hammering Firestore)
  const flushPendingPrefs = useCallback(async () => {
    if (!user || !profileReady) return;
    const patch = pendingPrefsRef.current;
    pendingPrefsRef.current = {};
    if (Object.keys(patch).length === 0) return;

    const uid = sanitizeFirestoreId(user.uid);
    const userDocRef = doc(db, 'users', uid);
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.preferredCity) payload.preferredCity = patch.preferredCity;
    if (typeof patch.preferredCommune === 'string') {
      payload.preferredCommune = patch.preferredCommune.slice(0, 80);
    }
    if (patch.uiPrefs) {
      const merged = sanitizeUiPrefs({ ...(cloudPrefs?.uiPrefs || {}), ...patch.uiPrefs });
      if (merged) payload.uiPrefs = merged;
    }

    setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
    try {
      await updateDoc(userDocRef, payload);
      setSyncError(null);
      setSyncStatus('synced');
    } catch (err) {
      if (isNetworkError(err)) {
        setSyncStatus('offline');
        setSyncError('Hors ligne : préférences conservées localement.');
      } else {
        setSyncStatus('error');
        setSyncError('Impossible d’enregistrer vos préférences dans le cloud.');
        console.warn('[Auth] Échec sauvegarde préférences:', err);
      }
    }
  }, [user, profileReady, cloudPrefs]);

  const saveUserPrefsToCloud = useCallback(
    (patch: Partial<CloudUserPrefs>) => {
      if (!user) return;
      pendingPrefsRef.current = {
        ...pendingPrefsRef.current,
        ...patch,
        uiPrefs: patch.uiPrefs
          ? { ...(pendingPrefsRef.current.uiPrefs || {}), ...patch.uiPrefs }
          : pendingPrefsRef.current.uiPrefs,
      };
      setCloudPrefs((prev) => ({
        ...(prev || {}),
        ...patch,
        uiPrefs: patch.uiPrefs ? { ...(prev?.uiPrefs || {}), ...patch.uiPrefs } : prev?.uiPrefs,
      }));
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void flushPendingPrefs();
      }, SYNC_DEBOUNCE_MS);
    },
    [user, flushPendingPrefs]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  // Sync preferredCity debounced ONLY after initial cloud hydration has completed
  const lastSyncedCityRef = useRef<CityId | null>(null);
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    if (lastSyncedCityRef.current === null) {
      lastSyncedCityRef.current = cloudPrefs?.preferredCity || cityId;
      return;
    }
    if (lastSyncedCityRef.current === cityId) return;
    lastSyncedCityRef.current = cityId;
    saveUserPrefsToCloud({ preferredCity: cityId });
  }, [authReady, user, profileReady, cityId, cloudPrefs?.preferredCity, saveUserPrefsToCloud]);

  // Listen to user's favorites for the active city (strictly bounded & auth-gated)
  useEffect(() => {
    if (!authReady || !user || !profileReady) {
      setCloudFavorites([]);
      return;
    }

    const uid = sanitizeFirestoreId(user.uid);
    const favPath = `users/${uid}/favorites`;
    const favQuery = query(
      collection(db, 'users', uid, 'favorites'),
      where('ownerId', '==', user.uid),
      where('cityId', '==', cityId),
      limit(60)
    );

    const unsub = onSnapshot(
      favQuery,
      (snapshot) => {
        const list: CloudFavoriteItem[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            cityId: (d.cityId as CityId) || cityId,
            type: (d.type as 'line' | 'stop' | 'trip') || 'line',
            title: String(d.title || ''),
            subtitle: String(d.subtitle || ''),
            routeId: d.routeId ? String(d.routeId) : undefined,
            stopId: d.stopId ? String(d.stopId) : undefined,
            color: d.color ? String(d.color) : undefined,
            textColor: d.textColor ? String(d.textColor) : undefined,
          });
        });
        setCloudFavorites(list);
      },
      (error) => {
        if (isNetworkError(error)) {
          setSyncStatus('offline');
          return;
        }
        try {
          handleFirestoreError(error, OperationType.LIST, favPath);
        } catch (wrapped) {
          console.warn('[Firestore] Impossible de lire les favoris:', wrapped);
        }
      }
    );

    return () => unsub();
  }, [authReady, user, profileReady, cityId]);

  const enterGuestMode = useCallback(() => {
    setIsGuest(true);
    setGuestChosen(true);
    setSessionExpired(false);
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, 'true');
      localStorage.setItem(GUEST_CHOSEN_KEY, 'true');
    } catch {}
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      await ensureCapacitorPersistence();
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(mapAuthErrorToFrench(err));
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) throw new Error('Veuillez saisir votre adresse e-mail.');
    if (!password) throw new Error('Veuillez saisir votre mot de passe.');
    try {
      await ensureCapacitorPersistence();
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      throw new Error(mapAuthErrorToFrench(err));
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      const cleanEmail = email.trim();
      if (!cleanEmail) throw new Error('Veuillez saisir votre adresse e-mail.');
      if (password.length < 6) throw new Error('Le mot de passe doit contenir au moins 6 caractères.');
      try {
        await ensureCapacitorPersistence();
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const cleanName = (displayName || '').trim().slice(0, 80);
        if (cleanName && cred.user) {
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        }
      } catch (err) {
        throw new Error(mapAuthErrorToFrench(err));
      }
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) throw new Error('Veuillez saisir votre adresse e-mail.');
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err) {
      throw new Error(mapAuthErrorToFrench(err));
    }
  }, []);

  const signOutUser = useCallback(async () => {
    explicitSignOutRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingPrefsRef.current = {};
    lastSyncedCityRef.current = null;
    hydratedUidRef.current = null;
    try {
      localStorage.removeItem(HAD_SESSION_KEY);
    } catch {}
    await signOut(auth);
    enterGuestMode();
  }, [enterGuestMode]);

  const saveFavoriteToCloud = useCallback(
    async (item: Omit<CloudFavoriteItem, 'id'> & { id?: string }) => {
      if (!user || !profileReady) return;
      const uid = sanitizeFirestoreId(user.uid);
      const favId = sanitizeFirestoreId(
        item.id || `${item.type}_${item.cityId}_${item.routeId || item.stopId || item.title}`
      );
      const docPath = `users/${uid}/favorites/${favId}`;
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      try {
        const ref = doc(db, 'users', uid, 'favorites', favId);
        const existingSnap = await getDoc(ref);
        const basePayload: Record<string, unknown> = {
          id: favId,
          ownerId: user.uid,
          cityId: item.cityId,
          type: item.type,
          title: item.title.slice(0, 120),
          subtitle: (item.subtitle || '').slice(0, 200),
          updatedAt: serverTimestamp(),
        };
        if (item.routeId) basePayload.routeId = item.routeId.slice(0, 128);
        if (item.stopId) basePayload.stopId = item.stopId.slice(0, 128);
        if (item.color) basePayload.color = item.color.slice(0, 16);
        if (item.textColor) basePayload.textColor = item.textColor.slice(0, 16);

        if (!existingSnap.exists()) {
          await setDoc(ref, { ...basePayload, createdAt: serverTimestamp() });
        } else {
          await updateDoc(ref, basePayload);
        }
        setSyncStatus('synced');
      } catch (err) {
        if (isNetworkError(err)) {
          setSyncStatus('offline');
          return;
        }
        setSyncStatus('error');
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    },
    [user, profileReady]
  );

  const removeFavoriteFromCloud = useCallback(
    async (favId: string) => {
      if (!user) return;
      const uid = sanitizeFirestoreId(user.uid);
      const cleanFavId = sanitizeFirestoreId(favId);
      const docPath = `users/${uid}/favorites/${cleanFavId}`;
      setSyncStatus(navigator.onLine ? 'syncing' : 'offline');
      try {
        await deleteDoc(doc(db, 'users', uid, 'favorites', cleanFavId));
        setSyncStatus('synced');
      } catch (err) {
        if (isNetworkError(err)) {
          setSyncStatus('offline');
          return;
        }
        setSyncStatus('error');
        handleFirestoreError(err, OperationType.DELETE, docPath);
      }
    },
    [user]
  );

  const shouldPromptAuth = authReady && !user && (!guestChosen || sessionExpired);

  return {
    user,
    authReady,
    isGuest,
    guestChosen,
    sessionExpired,
    shouldPromptAuth,
    profileReady,
    cloudFavorites,
    cloudPrefs,
    syncStatus,
    syncError,
    mergedCount,
    enterGuestMode,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signOutUser,
    saveUserPrefsToCloud,
    saveFavoriteToCloud,
    removeFavoriteFromCloud,
  };
}
