import { CLE_STOCK_VENTE, apiVente } from "../../../venteRole"
import { create } from 'zustand';
import { getUrlServer } from '../../../../../../configServer';
import { useQueryClient } from '@tanstack/react-query';
import { Conditioning } from '../../../index/NewDeliveryadmin';
import { persist } from 'zustand/middleware'
import { getConditioningId } from '../../../../approvisonnement/conditioning'
import { stockVendable } from '../../../venteRole'
import { enregistrerNettoyageCompte } from '../../../../../../Modules/Authentification/services/donneesCompte'

const API_URL = getUrlServer()

export interface SelectedProduct {
  id: string
  name: string
  price: number
  quantity: number
  total: number
  image?: string | null
  size: string
  quantite_magasin_initiale: number
  conditionnements?: Conditioning[]
  conditionconfig: {
    selectedConditioning: Conditioning, conditionedQuantity: number, quantity: number
    /** Prix négocié pour cette vente (1 palette à 1 500 pour l'un, 1 700 pour l'autre) ; absent = prix de la fiche. */
    prixConditionnement?: number
  }[]
  quantite_livreur_initiale?: number // For mapping from store data
  /** Article suivi par numéro de série : la quantité = nombre de numéros choisis. */
  suiviSerie?: boolean
  numerosSerie?: string[]
}

interface UpdateStockFunction {
  (productId: string, newQuantity: number): Promise<void>
}

interface ProductStore {
  selectedProducts: SelectedProduct[]
  addProduct: (product: Omit<SelectedProduct, 'quantity' | 'total' | 'conditionconfig'> & { quantite_magasin_initiale: number; conditionnements?: Conditioning[] }) => void
  removeProduct: (id: string) => void
  updateUnitQuantity: (id: string, newQuantity: number, updateStock?: UpdateStockFunction, force?: boolean) => void
  addConditioning: (productId: string, conditioningId: string, conditionedQuantity: number, force?: boolean) => void
  updateConditionedQuantity: (productId: string, conditioningId: string, newConditionedAmount: number) => void
  removeConditioning: (productId: string, conditioningId: string) => void
  updatePrice: (id: string, newPrice: number) => void
  /** Prix d'un conditionnement pour cette vente ; null revient au prix de la fiche. */
  updateConditioningPrice: (productId: string, conditioningId: string, prix: number | null) => void
  /** Unités choisies d'un article suivi par numéro de série. */
  setNumerosSerie: (id: string, numeros: string[]) => void
  clearProducts: () => void
  totalAmount: number
  updateProductStock?: UpdateStockFunction
  setUpdateStockFn: (fn: UpdateStockFunction) => void
  refreshProductsFromServer: () => Promise<void>
  _hasHydrated: boolean
  setHasHydrated: (value: boolean) => void
}

/** Prix appliqué à un conditionnement de la vente : négocié s'il a été saisi, sinon celui de la fiche. */
export const prixDuConditionnement = (config: SelectedProduct['conditionconfig'][number]) =>
  Number(config.prixConditionnement ?? config.selectedConditioning?.prix_conditionnement) || 0

const calculateProductTotals = (product: SelectedProduct) => {
  const quantity = Number(product.quantity) || 0
  const price = Number(product.price) || 0
  const stockInitiale = Number(product.quantite_magasin_initiale || product.quantite_livreur_initiale) || 0
  let newQuantity = quantity
  let newTotal = quantity * price

  if (product.conditionconfig && product.conditionconfig.length > 0) {
    product.conditionconfig.forEach((config) => {
      const condQty = Number(config.conditionedQuantity) || 0
      const facteur = Number(config.selectedConditioning?.facteur) || 1
      const condPrice = prixDuConditionnement(config)

      const tempQuantity = condQty * facteur
      const tempTotal = condQty * condPrice
      newQuantity += tempQuantity
      newTotal += tempTotal
    })
  }

  return { newQuantity, newTotal, stockInitiale }
}

export const useProductStore = create<ProductStore>()(
  persist(
    (set, get) => ({
      selectedProducts: [],
      totalAmount: 0,
      updateProductStock: undefined,
      _hasHydrated: false,
      setHasHydrated: (value) => set({ _hasHydrated: value }),

      setUpdateStockFn: (fn) => set({ updateProductStock: fn }),

      addProduct: (product) => {
        const state = get()
        const existingProduct = state.selectedProducts.find(p => p.id === product.id)
        if (existingProduct) return

        const initialProduct: SelectedProduct = {
          ...product,
          quantity: 0,
          total: 0,
          conditionconfig: [],
        }

        set({
          selectedProducts: [...state.selectedProducts, initialProduct],
          totalAmount: state.totalAmount,
        })
      },

      removeProduct: (id) => {
        const state = get()
        const toRemove = state.selectedProducts.find(p => p.id === id)
        set({
          selectedProducts: state.selectedProducts.filter(p => p.id !== id),
          totalAmount: state.totalAmount - (toRemove ? toRemove.total : 0),
        })
      },

      updateUnitQuantity: (id, newQuantity, updateStock, force) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === id)
        if (!product) return

        const totalUsedUnits = product.conditionconfig.reduce(
          (sum, config) => sum + (Number(config.conditionedQuantity) || 0) * (config.selectedConditioning?.facteur || 1),
          0
        )
        const stockInitiale = Number(product.quantite_magasin_initiale || product.quantite_livreur_initiale) || 0
        const safeQty = force ? newQuantity : Math.min(newQuantity, stockInitiale - totalUsedUnits)
        if (updateStock) updateStock(id, safeQty).catch(console.error)

        const updatedProduct = {
          ...product,
          quantity: safeQty,
        }

        const { newTotal } = calculateProductTotals(updatedProduct)
        updatedProduct.total = newTotal

        set({
          selectedProducts: state.selectedProducts.map(p => p.id === id ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === id ? newTotal : p.total), 0),
        })
      },

      addConditioning: (productId, conditioningId, conditionedQuantity, force) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === productId)
        if (!product || !product.conditionnements) return

        const selectedCond = product.conditionnements.find(c => getConditioningId(c._id) === conditioningId)
        if (!selectedCond) return

        const totalUsedUnits = product.conditionconfig.reduce(
          (sum, config) => sum + config.conditionedQuantity * (config.selectedConditioning?.facteur || 1),
          0
        ) + product.quantity
        const maxPossible = Math.floor((product.quantite_magasin_initiale - totalUsedUnits) / selectedCond.facteur)
        const safeQty = force ? Math.max(1, conditionedQuantity) : Math.min(Math.max(1, conditionedQuantity), maxPossible)

        if (safeQty <= 0) return

        const newConfig = {
          selectedConditioning: selectedCond,
          conditionedQuantity: safeQty,
          quantity: safeQty * selectedCond.facteur,
        }

        const updatedProduct = {
          ...product,
          conditionconfig: [...product.conditionconfig, newConfig],
        }

        const { newTotal } = calculateProductTotals(updatedProduct)
        updatedProduct.total = newTotal

        set({
          selectedProducts: state.selectedProducts.map(p => p.id === productId ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === productId ? newTotal : p.total), 0),
        })
      },

      updateConditionedQuantity: (productId, conditioningId, newConditionedAmount) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === productId)
        if (!product) return

        const totalUsedUnits = product.conditionconfig.reduce(
          (sum, config) => sum + (getConditioningId(config.selectedConditioning._id) !== conditioningId ? config.conditionedQuantity * (config.selectedConditioning?.facteur || 1) : 0),
          0
        ) + product.quantity
        const selectedCond = product.conditionnements?.find(c => getConditioningId(c._id) === conditioningId)
        if (!selectedCond) return

        const maxPossible = Math.floor((product.quantite_magasin_initiale - totalUsedUnits) / selectedCond.facteur)
        const safeQty = Math.min(Math.max(0, newConditionedAmount), maxPossible)

        const updatedProduct = {
          ...product,
          conditionconfig: product.conditionconfig.map(config =>
            getConditioningId(config.selectedConditioning._id) === conditioningId
              ? { ...config, conditionedQuantity: safeQty, quantity: safeQty * config.selectedConditioning.facteur }
              : config
          ),
        }

        const { newTotal } = calculateProductTotals(updatedProduct)
        updatedProduct.total = newTotal

        set({
          selectedProducts: state.selectedProducts.map(p => p.id === productId ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === productId ? newTotal : p.total), 0),
        })
      },

      removeConditioning: (productId, conditioningId) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === productId)
        if (!product) return

        const updatedProduct = {
          ...product,
          conditionconfig: product.conditionconfig.filter(config => getConditioningId(config.selectedConditioning._id) !== conditioningId),
        }

        const { newTotal } = calculateProductTotals(updatedProduct)
        updatedProduct.total = newTotal

        set({
          selectedProducts: state.selectedProducts.map(p => p.id === productId ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === productId ? newTotal : p.total), 0),
        })
      },

      updatePrice: (id, newPrice) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === id)
        if (!product) return

        const updatedProduct = {
          ...product,
          price: Number(newPrice) || 0,
        }

        const { newTotal } = calculateProductTotals(updatedProduct)
        updatedProduct.total = newTotal

        set({
          selectedProducts: state.selectedProducts.map(p => p.id === id ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === id ? newTotal : p.total), 0),
        })
      },

      updateConditioningPrice: (productId, conditioningId, prix) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === productId)
        if (!product) return
        const updatedProduct = {
          ...product,
          conditionconfig: product.conditionconfig.map(config => {
            if (getConditioningId(config.selectedConditioning._id) !== conditioningId) return config
            const { prixConditionnement: _ancien, ...reste } = config
            void _ancien
            return prix == null ? reste : { ...reste, prixConditionnement: prix }
          }),
        }
        updatedProduct.total = calculateProductTotals(updatedProduct).newTotal
        set({
          selectedProducts: state.selectedProducts.map(p => p.id === productId ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === productId ? updatedProduct.total : p.total), 0),
        })
      },

      setNumerosSerie: (id, numeros) => {
        const state = get()
        const product = state.selectedProducts.find(p => p.id === id)
        if (!product) return
        const uniques = [...new Map(numeros.map(n => [n.trim().toUpperCase(), n.trim()])).values()].filter(Boolean)
        const updatedProduct = { ...product, numerosSerie: uniques, quantity: uniques.length, conditionconfig: [] }
        updatedProduct.total = calculateProductTotals(updatedProduct).newTotal
        set({
          selectedProducts: state.selectedProducts.map(p => p.id === id ? updatedProduct : p),
          totalAmount: state.selectedProducts.reduce((sum, p) => sum + (p.id === id ? updatedProduct.total : p.total), 0),
        })
      },

      clearProducts: () => set({ selectedProducts: [], totalAmount: 0 }),

      refreshProductsFromServer: async () => {
        try {
          const res = await fetch(`${API_URL}`, {
            headers: {
              Authorization: `Bearer ${localStorage.getItem('access_token')}`,
            },
          })
          const data = await res.json()
          console.log('🟢 Articles mis à jour depuis le serveur :', data)
        } catch (err) {
          console.error('Erreur lors du rechargement des articles :', err)
        }
      },
    }),
    {
      name: 'product-store',
      partialize: (state) => ({
        selectedProducts: state.selectedProducts,
        totalAmount: state.totalAmount,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true)
      },
    }
  )
)

export const useProductSelection = () => {
  const queryClient = useQueryClient()
  const store = useProductStore()

  const addSelectedProductsFromIds = (selectedIds: string[]) => {
    // Même clé que la page « Nouvelle vente » : sinon le panier reste vide à l'étape 2.
    const categoriesData = queryClient.getQueryData<{ produits: any[] }[]>([CLE_STOCK_VENTE, apiVente().stock])
    if (!categoriesData) return

    selectedIds.forEach(id => {
      const alreadyAdded = useProductStore.getState().selectedProducts.some(p => p.id === id)
      if (alreadyAdded) return

      for (const category of categoriesData) {
        const foundProduct = category.produits.find(p => p._id === id)
        if (foundProduct) {
          store.addProduct({
            id: foundProduct._id,
            name: foundProduct.nom,
            price: foundProduct.prix,
            image: foundProduct.image || null,
            size: foundProduct.unite,
            quantite_magasin_initiale: stockVendable(foundProduct),
            conditionnements: foundProduct.suivi_serie ? [] : foundProduct.conditionnements || [],
            suiviSerie: Boolean(foundProduct.suivi_serie),
            numerosSerie: [],
          })
          break
        }
      }
    })
  }

  // Aligne le panier sur la sélection de la page produits : les produits
  // décochés sont retirés, les nouveaux arrivent avec une quantité de 1.
  const syncSelectedProductsWithIds = (selectedIds: string[]) => {
    useProductStore.getState().selectedProducts
      .filter(p => !selectedIds.includes(p.id))
      .forEach(p => useProductStore.getState().removeProduct(p.id))
    const avant = new Set(useProductStore.getState().selectedProducts.map(p => p.id))
    addSelectedProductsFromIds(selectedIds)
    useProductStore.getState().selectedProducts
      .filter(p => !avant.has(p.id) && !p.suiviSerie && p.quantity === 0 && p.conditionconfig.length === 0)
      .forEach(p => useProductStore.getState().updateUnitQuantity(p.id, 1))
  }

  return {
    ...store,
    addSelectedProductsFromIds,
    syncSelectedProductsWithIds,
  }
}

// Panier du magasin précédent : vidé à la déconnexion et au changement de compte.
enregistrerNettoyageCompte(() => {
  const { selectedProducts, totalAmount } = useProductStore.getState()
  if (selectedProducts.length || totalAmount) useProductStore.setState({ selectedProducts: [], totalAmount: 0 })
})

export type { Conditioning }