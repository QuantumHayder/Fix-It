from behave import given, when, then
from playwright.sync_api import expect

@given('I navigate to the website')
def step_open_page(context):
    context.po.open()

@when('I click the "Cart" link')
def step_click_cart_link(context):
    context.po.cart_link.click()

@then("I should be redirected to the cart page with the title 'Cart'")
def step_see_cart_page(context):
    expect(context.page).to_have_url('http://example.com/cart')
    expect(context.page).to_have_title('Cart')
