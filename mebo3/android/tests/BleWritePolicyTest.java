package com.mebo.robot3;
public final class BleWritePolicyTest {
    private static void check(boolean pass){if(!pass)throw new AssertionError("BLE policy regression");}
    public static void main(String[] args){
        check(BleWritePolicy.preferred(0x04)==1);
        check(BleWritePolicy.preferred(0x08)==2);
        check(BleWritePolicy.preferred(0x0c)==1);
        check(BleWritePolicy.preferred(0x10)==0);
        check(BleWritePolicy.alternate(0x0c,1)==2);
        check(BleWritePolicy.alternate(0x0c,2)==1);
        check(BleWritePolicy.alternate(0x04,1)==0);
        check(BleWritePolicy.alternate(0x08,2)==0);
        check(BleWritePolicy.allowedBeforeVerification("?"));
        check(BleWritePolicy.allowedBeforeVerification("STOP"));
        for(String invalid:new String[]{"HELLO","F","B","R","L","MODE AVOID","DRIVE 120 120","PING","CONFIG 500 1 0 0"})
            check(!BleWritePolicy.allowedBeforeVerification(invalid));
        System.out.println("BLE write preference, alternate support and legacy-safe gate passed");
    }
}
