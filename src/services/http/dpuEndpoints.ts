export const DPU_HOST = "https://dpu.shivinfotech.co.in";

export const DPU = {
  settings: "/Login/settings",
  putVillage: "/Login/PutVillage",
  getVillageId: "/Login/getVillageId", //                    GET    (was /home/getVillageId)
  userReportConfig: "/Login/UserReportConfig", //            GET    (was /home/userReportConfig)
  farmerCollectionDpu: "/Login/FarmerCollectionDpu", //      POST   body { Payload: encrypt({ Id: "7010101,7090812" }) } (was GET ?id=)
  farmerMaster: "/Login/FarmerMaster", //                    POST   (was /home/farmermaster)
  vlccCollection: "/Login/VlccCollection", //                GET    (was /home/VlccCollection)

  collectionBulkQuality: "/Login/collectionbulkquality", //  GET    (was /home/collectionbulkquality)
  farmerMilkEntry: "/Login/FarmerMilkEntry", //              POST   (was /home/FarmerMilkEntry)
  dashboardLinechart: "/Login/dashboardLinechart", //        GET    (was /home/dashboardLinechart)
  topMilkSupplier: "/Login/topMilkSupplier", //              GET    (was /home/topMilkSupplier)
  getFarmerBill: "/Login/getFarmerBill", //                  GET    (was /dairy/dairy/getFarmerBill)
  addUserAccess: "/Login/addUserAccess", //                  POST   (was /dairy/dairy/addUserAccess)
  cleaningReport: "/Login/cleaningReport", //                GET    (was /dairy/dairy/cleaningReport)
  updateFarmerFlag: "/Login/updatefarmerflag", //            GET    (was /dairy/dairy/updatefarmerflag)
  getAccountLedger: "/Login/getaccountledger",
  paymentVoucher: "/Login/paymentvoucher", //                POST   payload (was /dairy/dairy/paymentvoucher)
  paymentVoucherList: "/Login/paymentvoucherlist", //        POST   payload (Postman: GET gives 405) (was /dairy/dairy/paymentvoucherlist)
  paymentVoucherDelete: "/Login/paymentvoucherdelete", //    POST   payload
  getRate: "/Login/getRate",
  getRateStatus: "/Login/GetRateStatus",
  showRateWeb: "/Login/ShowRateWeb",
  dpuSyncAsync: "/Login/dpuSyncAsync",
  // collection
  vlcMilkCollection: "/Login/VlcMilkCollection",
  milkCollectionVlc: "/Login/MilkCollectionvlc",
  milkCollection: "/Login/MilkCollection",
  
  importMilkCollection: "/Login/MilkCollection",
  farmerCollection: "/Login/FarmerCollection",
  getCDAReport: "/Login/getCDAReport",

  updateMilkEntry: "/Login/updateMilkEntry",
  farmerCollectionDelete: "/Login/FarmerCollectionDelete",
  // standard deduction
  farmerMasterCN: "/Login/FarmerMasterCN",
  farmerMasterCNEntry: "/Login/FarmerMasterCNEntry",
  farmerMasterVlccDed: "/Login/FarmerMasterVlccDed",
  villageMasterCNEntry: "/Login/VillageMasterCNEntry",
  // deduction entry
  billDeductionDetailsMA: "/Login/billDeductionDetailsMA",
  billDeductionDetailsMATrial: "/Login/billDeductionDetailsMATrial", // Deduction Entry Trial
  getBillHead: "/Login/getBillHead",
  addBillDeduction: "/Login/addBillDeduction",
  // deduction master
  addDeductionMaster: "/Login/AddDeductionMaster", //        POST   sealed Payload (login token needed)
  billHead: "/Login/BillHead", //                            POST   sealed Payload { PlantId } -> list of heads
  deductionPriority: "/Login/DeductionPriority", //          POST   sealed Payload [ { PlantId, Date, RefCode, Priority } ] (save)
  getDeductionPriorities: "/Login/GetDeductionPriorities", // POST   sealed Payload { PlantId } -> saved priorities
  // adjust master (auto / manual deduction per farmer, per station)
  addAdjustMaster: "/Login/AdjustMaster", //                 POST   sealed Payload [ AdjustMasterRequest, ... ] (save)
  getAdjustMaster: "/Login/GetAdjustMaster", //              POST   sealed Payload { StationId, DeductionCode } -> Auto list + Manual list
  // farmer bill
  milkBillProcessMA: "/Login/MilkBillProcessMA",
  milkBillProcessMATrial: "/Login/MilkBillProcessMATrial", // Farmer Bill Trial
  getMilkBillFreeze: "/Login/GetMilkBillFreeze",
  milkBillPaySummMA: "/Login/MilkBillPaySummMA", //         Payment Summary
  supplierPaymentSummary: "/Login/supplierPaymentSummary", // GET Supplier Payment Summary (fromdate, todate, stationid, plantid)
  bankPaymentSummary: "/Login/bankPaymentSummary", //       GET    Bank Payment Summary (fromdate, todate, stationid, plantid)
  // settings (Mobile App Settings + DPU Settings)
  saveDairyMenu: "/Login/SaveDairyMenu",
  getDairyMenu: "/Login/GetDairyMenu",
  saveMyDairyUserAccess: "/Login/SaveMyDairyUserAccess",
  getUserAccess: "/Login/GetUserAccess",
  saveDpuSettings: "/Login/SaveDPUSettings",
  getDpuSettings: "/Login/GetDPUSettings",
  // Eko Milk Settings
  settingsCorrection: "/Login/SettingsCorrection",
  getEkoCorrectionRecords: "/Login/GetEkoCorrectionRecords",
  correctorSample: "/Login/correctorSample",
  getCorrectorRecords: "/Login/GetCorrectorRecords",
  updateCorrectorFlag: "/Login/UpdateCorrectorFlag",
  updateEkoCorrectionFlag: "/Login/UpdateEkoCorrectionFlag",

  getSalesPurchase: "/Login/GetSalesPurchase",
  salePurchaseSave: "/Login/SalePurchaseSave",
  deleteSalesPurchase: "/Login/DeleteSalesPurchase",

  addMilkPurchaseParty: "/Login/AddMilkPurchaseParty",
  addTankerDispatch: "/Login/AddTankerDispatch",
  milkPurchaseParties: "/Login/MilkPurchaseParties",
  addRetailMilkSales: "/Login/AddRetailMilkSales",
  getRetailMilkSales: "/Login/GetRetailMilkSales",
  getRetailMilkSalesBill: "/Login/GetRetailMilkSalesBill",

  milkReconciliation:
    import.meta.env.VITE_MILK_RECONCILIATION_PATH || "/Login/GetTankerDispatch",
} as const;